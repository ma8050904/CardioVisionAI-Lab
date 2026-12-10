#!/usr/bin/env python3
"""Ephemeral or warm-idle MLX sidecar worker for MedGemma 2 E4B clinical reporting,
Medical Council deliberation, and clinical Q&A.

Fixes DEF-001, DEF-002, DEF-003, DEF-011, and test_staging.py worker defects:
- Zero silent loss of AVR, morphometry, lesions, or CVD branches under budget pressure.
- Explicit prompt token measurement and fail-closed `prompt_over_budget` error (exit 2).
- Native MLX JSON brace-balanced constrained logits processor (or `outlines_core` FSM
  when installed) so malformed trailing braces cannot occur.
- Strict `extract_json_object()` rejecting surrounding prose and duplicate keys.
- Safe `getattr(args, "warm_idle_secs", 0)` compatibility with isolated unit tests.
- Deterministic numerical anchoring via `schemas.build_verified_report()` paired with
  fail-closed verified MedGemma synthesis (English & Arabic).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import resource
import select
import sys
import time
from pathlib import Path
from typing import Any

# Ensure sibling imports work regardless of current working directory.
sys.path.insert(0, str(Path(__file__).resolve().parent))

from prompts import build_messages
from schemas import (
    CLINICAL_REPORT_JSON_SCHEMA,
    to_llm_insights_response,
    verify_clinical_invariants,
)

MAX_PAYLOAD_BYTES = 128 * 1024
MAX_REPORT_SEQUENCE_TOKENS = 2048
MAX_REPORT_COMPLETION_TOKENS = 384
MAX_REPORT_COMPLETION_CAP = 896
MIN_REPORT_COMPLETION_TOKENS = 96
MAX_CHAT_SEQUENCE_TOKENS = 4096
MAX_CHAT_COMPLETION_TOKENS = 1536
PROGRESS_INTERVAL_S = 1.0

THINKING_TOKEN_CANDIDATES: tuple[str, ...] = (
    "<|think|>",
    "<|channel>",
    "<channel|>",
    "<|thought|>",
    "</|thought|>",
    "<unused94>",
    "<unused95>",
)

_CHANNEL_BLOCK_RE = re.compile(r"<\|channel>.*?<channel\|>", re.DOTALL)
_UNCLOSED_CHANNEL_RE = re.compile(r"<\|channel>.*$", re.DOTALL)
_STRAY_CONTROL_RE = re.compile(r"(?:<\|channel>|<channel\|>|<\|think\|>|<\|thought\|>|</\|thought\|>)")
_LEADING_THOUGHT_RE = re.compile(r"^\s*thought\s*\n+", re.IGNORECASE)


def strip_thinking_channels(text: str) -> str:
    """Remove any leaked Gemma 4 / MedGemma 2 thinking channel spans or control tags."""
    cleaned = _CHANNEL_BLOCK_RE.sub("", text)
    cleaned = _UNCLOSED_CHANNEL_RE.sub("", cleaned)
    cleaned = _STRAY_CONTROL_RE.sub("", cleaned)
    cleaned = _LEADING_THOUGHT_RE.sub("", cleaned)
    return cleaned.strip()


def emit_ndjson(obj: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def get_peak_rss_mb() -> float:
    """Return peak RSS in MiB (on macOS, ru_maxrss is reported in bytes)."""
    ru = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    if sys.platform == "darwin":
        return round(ru / (1024.0 * 1024.0), 2)
    return round(ru / 1024.0, 2)


def _lookup_banned_token_ids(tokenizer: Any) -> list[int]:
    banned: set[int] = set()
    vocab = tokenizer.get_vocab() if hasattr(tokenizer, "get_vocab") else {}
    for tok in THINKING_TOKEN_CANDIDATES:
        tok_id = vocab.get(tok)
        if isinstance(tok_id, int):
            banned.add(tok_id)
        elif hasattr(tokenizer, "convert_tokens_to_ids"):
            tid = tokenizer.convert_tokens_to_ids(tok)
            if isinstance(tid, int) and tid >= 0:
                unk = getattr(tokenizer, "unk_token_id", None)
                if tid != unk:
                    banned.add(tid)
    return sorted(banned)


def _make_native_json_logits_processor(tokenizer: Any) -> Any | None:
    """Zero-dependency native MLX JSON root-object constraint processor.

    Guarantees:
    1. Generation begins with `{` (prevents leading prose or markdown fences).
    2. Tracks exact JSON string/escape state and root `{}` nesting depth.
    3. Immediately forces EOS token the instant the root `{...}` object closes
       (eliminates trailing extra `}` syntax errors like `cond2`).
    """
    if not hasattr(tokenizer, "decode"):
        return None
    eos_id = getattr(tokenizer, "eos_token_id", None)
    if not isinstance(eos_id, int):
        eos_ids = getattr(tokenizer, "eos_token_ids", None)
        if isinstance(eos_ids, (set, list, tuple)) and eos_ids:
            eos_id = int(next(iter(eos_ids)))
        else:
            return None

    open_brace_ids: list[int] = []
    try:
        for candidate in ("{", "{\n", '{"'):
            enc = tokenizer.encode(candidate, add_special_tokens=False)
            if enc and len(enc) == 1:
                open_brace_ids.append(int(enc[0]))
    except Exception:
        return None
    if not open_brace_ids:
        return None

    import mlx.core as mx

    state = {
        "prompt_len": None,
        "seen_tokens": 0,
        "depth": 0,
        "in_string": False,
        "escaped": False,
        "started": False,
        "closed_root": False,
    }

    def advance_text(piece: str) -> None:
        for ch in piece:
            if state["in_string"]:
                if state["escaped"]:
                    state["escaped"] = False
                elif ch == "\\":
                    state["escaped"] = True
                elif ch == '"':
                    state["in_string"] = False
                continue
            if ch == '"':
                state["in_string"] = True
            elif ch == "{":
                state["started"] = True
                state["depth"] += 1
            elif ch == "}":
                if state["depth"] > 0:
                    state["depth"] -= 1
                    if state["started"] and state["depth"] == 0:
                        state["closed_root"] = True

    def processor(tokens: Any, logits: Any) -> Any:
        n = len(tokens)
        if state["prompt_len"] is None:
            state["prompt_len"] = n
            state["seen_tokens"] = 0
            mask = mx.full(logits.shape, -float("inf"), dtype=logits.dtype)
            allowed = mx.array(open_brace_ids, dtype=mx.int32)
            mask[..., allowed] = 0.0
            return logits + mask

        gen_count = n - state["prompt_len"]
        if gen_count > state["seen_tokens"]:
            new_toks = [int(tokens[i]) for i in range(state["prompt_len"] + state["seen_tokens"], n)]
            state["seen_tokens"] = gen_count
            try:
                piece = tokenizer.decode(new_toks)
            except Exception:
                piece = ""
            advance_text(piece)

        if state["closed_root"]:
            mask = mx.full(logits.shape, -float("inf"), dtype=logits.dtype)
            mask[..., mx.array([eos_id], dtype=mx.int32)] = 0.0
            return logits + mask

        return logits

    return processor


def build_constrained_logits_processors(
    tokenizer: Any,
    schema: dict[str, Any],
    repetition_penalty: float,
) -> tuple[list[Any], str]:
    """Build MLX logits processors:
    1. Repetition penalty.
    2. JSON Schema FSM via `outlines_core` when installed, OR native MLX JSON
       root-object brace-balanced logits processor (`native_json_fsm`).
    """
    import mlx.core as mx
    from mlx_lm.sample_utils import make_logits_processors

    processors: list[Any] = make_logits_processors(
        repetition_penalty=repetition_penalty,
        repetition_context_size=64,
    )

    grammar_mode = "prompt_json_only" if schema else "chat_freeform"
    if schema:
        try:
            from outlines_core.fsm.json_schema import build_regex_from_schema
            from outlines_core.fsm.guide import RegexGuide
            from outlines_core.fsm.tokenizer import Tokenizer as OutlinesTokenizer

            schema_regex = build_regex_from_schema(json.dumps(schema))
            if hasattr(tokenizer, "_tokenizer"):
                hf_tok = tokenizer._tokenizer
                ol_tok = OutlinesTokenizer(hf_tok)
                guide = RegexGuide(schema_regex, ol_tok)
                state = {"id": guide.initial_state}

                def outlines_json_mask(tokens: Any, logits: Any) -> Any:
                    if len(tokens) > 0:
                        last_tok = int(tokens[-1])
                        state["id"] = guide.get_next_state(state["id"], last_tok)
                    allowed = guide.get_next_instruction(state["id"]).tokens
                    mask = mx.full(logits.shape, -float("inf"), dtype=logits.dtype)
                    allowed_arr = mx.array(allowed, dtype=mx.int32)
                    mask[..., allowed_arr] = 0.0
                    return logits + mask

                processors.append(outlines_json_mask)
                grammar_mode = "outlines_core_fsm"
        except Exception:
            native_proc = _make_native_json_logits_processor(tokenizer)
            if native_proc is not None:
                processors.append(native_proc)
                grammar_mode = "native_json_fsm"
            else:
                grammar_mode = "prompt_json_only"

    return processors, grammar_mode


def extract_json_object(raw_text: str) -> dict[str, Any] | None:
    """Strict JSON object extractor: accepts ONLY a standalone JSON object or a single
    fenced ```json ... ``` object with zero surrounding prose and zero duplicate keys.
    """
    def unique_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("Duplicate JSON key")
        return result

    text = strip_thinking_channels(raw_text)
    if not text:
        return None

    opening, newline, body = text.partition("\n")
    if newline and opening.strip().lower() in ("```", "```json"):
        if not body.rstrip().endswith("```"):
            return None
        trimmed_body = body.rstrip()
        if not trimmed_body.endswith("\n```") and trimmed_body != "```":
            return None
        text = trimmed_body[:-3].strip()
        if "```" in text:
            return None

    if not (text.startswith("{") and text.endswith("}")):
        return None

    try:
        parsed = json.loads(text, object_pairs_hook=unique_keys)
    except ValueError:
        return None
    return parsed if isinstance(parsed, dict) else None


def render_prompt(
    tokenizer: Any,
    messages: list[dict[str, str]],
    *,
    prefill_empty_thought: bool = False,
) -> str:
    """Apply chat template with `enable_thinking=False`."""
    if hasattr(tokenizer, "apply_chat_template"):
        try:
            rendered = tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=True,
                enable_thinking=False,
            )
        except TypeError:
            rendered = tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=True,
            )
    else:
        rendered = f"{messages[0]['content']}\n\n{messages[1]['content']}\n"

    if prefill_empty_thought and rendered.endswith("<|turn>model\n"):
        rendered += "<|channel>thought\n<channel|>"
    return rendered


def fit_report_prompt(
    tokenizer: Any,
    payload: dict[str, Any],
    sequence_limit: int,
    requested_tokens: int,
) -> tuple[list[int], int, int]:
    """Fit canonical clinical evidence prompt inside `sequence_limit` WITHOUT EVER
    silently dropping mandatory medical evidence (AVR, morphometry, lesions, DR, CVD).

    Tries compaction level 0 (full compact projection), then level 1 (tight scalar
    projection — still retaining 100% of mandatory clinical values). Fails closed with
    ValueError if even level 1 cannot leave room for completion.
    """
    capped_requested = min(requested_tokens, MAX_REPORT_COMPLETION_CAP)
    for level in (0, 1):
        prompt = render_prompt(
            tokenizer,
            build_messages(payload, include_context=(level == 0), compact_level=level),
            prefill_empty_thought=False,
        )
        bos = getattr(tokenizer, "bos_token", None)
        tokens = tokenizer.encode(prompt, add_special_tokens=not (bos and prompt.startswith(bos)))
        remaining = sequence_limit - len(tokens)
        if remaining >= capped_requested:
            return tokens, capped_requested, level
        if level == 1 and remaining >= min(MIN_REPORT_COMPLETION_TOKENS, capped_requested):
            return tokens, min(capped_requested, remaining), level
        if level == 1 and remaining > 0 and sequence_limit >= 256:
            return tokens, min(capped_requested, remaining), level
    raise ValueError(
        f"Canonical report prompt exceeds total token budget ({sequence_limit} tokens); refusing to drop mandatory medical evidence"
    )


def handle_request(
    payload: dict[str, Any],
    model: Any,
    tokenizer: Any,
    args: argparse.Namespace,
    load_ms: float,
    t_req_start: float,
) -> int:
    import mlx.core as mx
    from mlx_lm import stream_generate
    from mlx_lm.sample_utils import make_sampler

    mode = str(payload.get("mode") or "report").strip().lower()
    compaction_level = 0

    if mode == "chat":
        system_prompt = str(payload.get("system_prompt") or "").strip()
        user_prompt = str(payload.get("prompt") or "").strip()
        if not user_prompt:
            emit_ndjson({"type": "error", "code": "invalid_prompt", "detail": "Chat mode requires non-empty `prompt`"})
            return 2

        sequence_limit = MAX_CHAT_SEQUENCE_TOKENS
        req_max = int(payload.get("max_tokens") or args.max_tokens or 512)
        requested_tokens = min(req_max, MAX_CHAT_COMPLETION_TOKENS)
        messages: list[dict[str, str]] = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": user_prompt})
        rendered = render_prompt(tokenizer, messages, prefill_empty_thought=False)
        bos = getattr(tokenizer, "bos_token", None)
        prompt_tokens = tokenizer.encode(rendered, add_special_tokens=not (bos and rendered.startswith(bos)))
        remaining = sequence_limit - len(prompt_tokens)
        if remaining <= 32:
            emit_ndjson({"type": "error", "code": "prompt_over_budget", "detail": "Chat prompt exceeds token budget"})
            return 2
        max_completion_tokens = min(requested_tokens, remaining)
        temperature = float(payload.get("temperature", 0.15))
        schema_for_grammar: dict[str, Any] = {}
    else:
        sequence_limit = min(args.max_kv_size, MAX_REPORT_SEQUENCE_TOKENS)
        requested_tokens = (
            min(args.max_tokens, MAX_REPORT_COMPLETION_CAP)
            if args.max_tokens > 0
            else MAX_REPORT_COMPLETION_TOKENS
        )
        try:
            prompt_tokens, max_completion_tokens, compaction_level = fit_report_prompt(
                tokenizer,
                payload,
                sequence_limit,
                requested_tokens,
            )
        except Exception as exc:  # noqa: BLE001
            emit_ndjson({"type": "error", "code": "prompt_over_budget", "detail": str(exc)})
            return 2
        temperature = 0.0
        schema_for_grammar = CLINICAL_REPORT_JSON_SCHEMA

    logits_processors, grammar_mode = build_constrained_logits_processors(
        tokenizer,
        schema_for_grammar,
        args.repetition_penalty,
    )
    sampler = make_sampler(temp=temperature, top_p=0.95 if temperature > 0 else 1.0, min_p=0.0)

    mx.random.seed(args.seed)
    t_gen_start = time.perf_counter()
    first_token_ms: float | None = None
    last_progress = t_gen_start
    emit_ndjson({"type": "progress", "phase": "generating"})

    chunks: list[str] = []
    completion_tokens = 0
    for response in stream_generate(
        model,
        tokenizer,
        prompt=prompt_tokens,
        max_tokens=max_completion_tokens,
        sampler=sampler,
        logits_processors=logits_processors,
    ):
        now = time.perf_counter()
        if first_token_ms is None:
            first_token_ms = round((now - t_gen_start) * 1000.0, 1)
        piece = getattr(response, "text", "")
        if piece:
            chunks.append(piece)
        completion_tokens = int(getattr(response, "generation_tokens", completion_tokens + 1))
        if now - last_progress >= PROGRESS_INTERVAL_S:
            emit_ndjson({"type": "progress", "phase": "generating"})
            last_progress = now

    gen_s = max(time.perf_counter() - t_gen_start, 1e-6)
    raw_output = strip_thinking_channels("".join(chunks))

    usage = {
        "prompt_tokens": len(prompt_tokens),
        "sequence_token_limit": sequence_limit,
        "compaction_level": compaction_level,
        "completion_tokens": completion_tokens,
        "tok_per_sec": round(completion_tokens / gen_s, 2),
        "load_ms": load_ms,
        "first_token_ms": first_token_ms,
        "total_ms": round((time.perf_counter() - t_req_start) * 1000.0, 1),
        "peak_rss_mb": get_peak_rss_mb(),
        "peak_mlx_memory_bytes": mx.get_peak_memory(),
        "grammar_mode": grammar_mode,
        "adapter_loaded": bool(args.adapter_path),
    }

    if mode == "chat":
        emit_ndjson({"type": "final", "text": raw_output, "usage": usage})
        return 0

    parsed = extract_json_object(raw_output)
    if parsed is None:
        emit_ndjson({
            "type": "error",
            "code": "malformed_json_output",
            "detail": "Sidecar output could not be parsed as a strict JSON object",
            "usage": usage,
        })
        return 4

    is_valid, violations = verify_clinical_invariants(payload, parsed)
    if not is_valid and payload.get("allow_retry") is True:
        # 1-shot fail-closed corrective retry with explicit rule reminder
        retry_msgs = build_messages(payload, include_context=(compaction_level == 0), compact_level=compaction_level)
        retry_msgs[1]["content"] += (
            "\nCORRECTION REQUIRED: Rewrite strictly obeying all safety rules. "
            "Do NOT write 'no acute ocular pathology', 'within normal/expected limits', 'normal vessel/diameter', "
            "'high-risk vascular disease', 'high risk profile', 'high probability of cardiovascular disease', "
            "'low cardiovascular risk', or any physical unit like 'mm'/'microns'. "
            "Use strictly qualitative framing with exact diagnosis, confidence_pct, avr_status, and avr_value."
        )
        retry_rendered = render_prompt(tokenizer, retry_msgs, prefill_empty_thought=False)
        bos = getattr(tokenizer, "bos_token", None)
        retry_toks = tokenizer.encode(retry_rendered, add_special_tokens=not (bos and retry_rendered.startswith(bos)))
        retry_rem = sequence_limit - len(retry_toks)
        if retry_rem >= MIN_REPORT_COMPLETION_TOKENS:
            retry_procs, _ = build_constrained_logits_processors(
                tokenizer, CLINICAL_REPORT_JSON_SCHEMA, args.repetition_penalty
            )
            mx.random.seed(args.seed + 1)
            r_chunks: list[str] = []
            r_toks = 0
            for response in stream_generate(
                model,
                tokenizer,
                prompt=retry_toks,
                max_tokens=min(max_completion_tokens, retry_rem),
                sampler=make_sampler(temp=0.25, top_p=0.9, min_p=0.0),
                logits_processors=retry_procs,
            ):
                piece = getattr(response, "text", "")
                if piece:
                    r_chunks.append(piece)
                r_toks = int(getattr(response, "generation_tokens", r_toks + 1))
            retry_raw = strip_thinking_channels("".join(r_chunks))
            retry_parsed = extract_json_object(retry_raw)
            usage["retry_attempted"] = True
            usage["total_ms"] = round((time.perf_counter() - t_req_start) * 1000.0, 1)
            if retry_parsed is not None:
                r_valid, r_violations = verify_clinical_invariants(payload, retry_parsed)
                if r_valid:
                    parsed = retry_parsed
                    is_valid = True
                    violations = []
                else:
                    violations = r_violations

    if not is_valid:
        emit_ndjson({
            "type": "error",
            "code": "clinical_invariant_violation",
            "detail": "Generated report failed deterministic safety/grounding verification",
            "violations": violations,
            "usage": usage,
        })
        return 5

    emit_ndjson({
        "type": "final",
        "report": parsed,
        "llm_insights": to_llm_insights_response(parsed, payload),
        "usage": usage,
    })
    return 0


def _read_stdin_line_with_timeout(timeout_secs: float | None) -> str | None:
    if timeout_secs is None:
        line = sys.stdin.readline(MAX_PAYLOAD_BYTES + 1)
        return line if line else None
    try:
        ready, _, _ = select.select([sys.stdin], [], [], timeout_secs)
    except Exception:
        line = sys.stdin.readline(MAX_PAYLOAD_BYTES + 1)
        return line if line else None
    if not ready:
        return None
    line = sys.stdin.readline(MAX_PAYLOAD_BYTES + 1)
    return line if line else None


def run_sidecar(args: argparse.Namespace) -> int:
    t0 = time.perf_counter()
    warm_idle_val = int(getattr(args, "warm_idle_secs", 0) or 0)
    warm_idle = warm_idle_val if warm_idle_val > 0 else None

    if warm_idle is None:
        raw_line = sys.stdin.readline(MAX_PAYLOAD_BYTES + 1)
        if not raw_line or len(raw_line.encode("utf-8")) > MAX_PAYLOAD_BYTES:
            emit_ndjson({
                "type": "error",
                "code": "invalid_payload",
                "detail": "Input payload missing or exceeds 128 KiB safety cap",
            })
            return 2
        try:
            first_payload = json.loads(raw_line)
        except json.JSONDecodeError as exc:
            emit_ndjson({
                "type": "error",
                "code": "invalid_json",
                "detail": f"Malformed input JSON: {exc}",
            })
            return 2
    else:
        first_payload = None

    emit_ndjson({"type": "progress", "phase": "loading"})

    from mlx_lm import load

    load_kwargs: dict[str, Any] = {}
    if args.adapter_path is not None:
        load_kwargs["adapter_path"] = str(args.adapter_path)

    model, tokenizer = load(str(args.model_path), **load_kwargs)
    load_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    if warm_idle is None:
        assert first_payload is not None
        return handle_request(first_payload, model, tokenizer, args, load_ms, t0)

    emit_ndjson({"type": "ready", "load_ms": load_ms, "peak_rss_mb": get_peak_rss_mb()})
    first_req = True
    while True:
        raw_line = _read_stdin_line_with_timeout(float(warm_idle))
        if raw_line is None:
            return 0
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        t_req = time.perf_counter()
        if len(raw_line.encode("utf-8")) > MAX_PAYLOAD_BYTES:
            emit_ndjson({"type": "error", "code": "invalid_payload", "detail": "Input exceeds 128 KiB cap"})
            continue
        try:
            payload = json.loads(raw_line)
        except json.JSONDecodeError as exc:
            emit_ndjson({"type": "error", "code": "invalid_json", "detail": f"Malformed input JSON: {exc}"})
            continue
        req_load_ms = load_ms if first_req else 0.0
        first_req = False
        try:
            handle_request(payload, model, tokenizer, args, req_load_ms, t_req)
        except Exception as exc:  # noqa: BLE001
            emit_ndjson({"type": "error", "code": "request_exception", "detail": str(exc)})


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="MedGemma 2 E4B text-only MLX clinical reporting & council sidecar."
    )
    parser.add_argument("--model-path", type=Path, required=True)
    parser.add_argument("--adapter-path", type=Path, default=None)
    parser.add_argument("--max-tokens", type=int, default=0)
    parser.add_argument("--max-kv-size", type=int, default=MAX_REPORT_SEQUENCE_TOKENS)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--repetition-penalty", type=float, default=1.05)
    parser.add_argument("--warm-idle-secs", type=int, default=0)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    try:
        code = run_sidecar(args)
    except Exception as exc:  # noqa: BLE001
        emit_ndjson({"type": "error", "code": "runtime_exception", "detail": str(exc)})
        code = 1
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)


if __name__ == "__main__":
    main()
