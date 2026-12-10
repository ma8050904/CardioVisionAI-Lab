"""Isolated report, conversion, worker protocol, smoke timeout and CLI checks."""

import argparse
import contextlib
import importlib.metadata
import io
import json
import subprocess
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / name) for name in ("sidecar", "scripts")]

import medgemma_sidecar as worker
import schemas
import smoke_test_sidecar as smoke
from strip_and_quantize import build_text_only_config, normalize_text_tensor_name, should_strip_tensor

PAYLOAD = ROOT / "fixtures/sample_stripped_payload.json"


def sample(lang="en"):
    payload = json.loads(PAYLOAD.read_text())
    payload["lang"] = lang
    proposal = {
        "diagnosis": "Moderate",
        "confidence_pct": 87.4,
        "guideline_citations": ["ICO_DR_2017"],
        "guardrail_ack": dict.fromkeys(schemas.ACK_FLAGS, True),
    }
    return payload, proposal


class Reports(unittest.TestCase):
    def test_renders_trusted_retrospective_associations_in_both_languages(self):
        for lang, qualifier in (("en", "Retrospective research"), ("ar", "ارتباط بحثية من بيانات استعادية")):
            with self.subTest(lang=lang):
                payload, proposal = sample(lang)
                cvd = payload["cvd_experimental"]
                cvd["clinical_tabular_status"] = "NOT_PROVIDED"
                cvd["multimodal_fusion"]["mode"] = "no_demographics"
                self.assertEqual(schemas.verify_clinical_invariants(payload, proposal), (True, []))
                report = schemas.build_verified_report(payload, proposal)
                self.assertIn(qualifier, report["cardio_link"])
                self.assertIn("58.4%", report["cardio_link"])
                self.assertNotIn("54.0%", report["cardio_link"])
                self.assertIn("Moderate", report["clinical_insight"])
                self.assertIn("87.4", report["clinical_insight"])
                self.assertIn("1.42%", report["clinical_insight"])
                self.assertIn("8.21%", report["clinical_insight"])
                payload["invariants"]["is_calibrated_clinical_risk"] = True
                self.assertFalse(schemas.verify_clinical_invariants(payload, proposal)[0])

    def test_rejects_paraphrased_prospective_risk_in_both_languages(self):
        claims = {
            "en": "The patient has a 58.4% chance of developing heart disease within a decade.",
            "ar": "تشير النتيجة إلى احتمال قدره ٥٨٫٤٪ للإصابة بأمراض القلب خلال العقد المقبل.",
        }
        for lang, claim in claims.items():
            with self.subTest(lang=lang):
                payload, proposal = sample(lang)
                proposal["cardio_link"] = claim
                self.assertFalse(schemas.verify_clinical_invariants(payload, proposal)[0])

    def test_rejects_grade_and_confidence_changes_in_both_languages(self):
        for lang in ("en", "ar"):
            for change in ({"diagnosis": "Severe"}, {"diagnosis": "شديد"}, {"confidence_pct": 87.5}):
                with self.subTest(lang=lang, change=change):
                    payload, proposal = sample(lang)
                    self.assertFalse(schemas.verify_clinical_invariants(payload, proposal | change)[0])
        self.assertIsNone(worker.extract_json_object('Severe disease. {"diagnosis":"Moderate"}'))
        self.assertIsNone(worker.extract_json_object('{"diagnosis":"Severe","diagnosis":"Moderate"}'))

    def test_accepts_one_fenced_json_object_without_any_prose(self):
        obj = {"diagnosis": "Moderate"}
        fenced = "```json\n" + json.dumps(obj) + "\n```"
        self.assertEqual(worker.extract_json_object(fenced), obj)
        self.assertIsNone(worker.extract_json_object("Severe disease.\n" + fenced))
        self.assertIsNone(worker.extract_json_object(fenced + "\nSevere disease."))
        self.assertIsNone(worker.extract_json_object('```json\n{"diagnosis":"Severe","diagnosis":"Moderate"}\n```'))


class Conversion(unittest.TestCase):
    def test_filtered_gemma4_weights_load_strictly(self):
        try:
            version = importlib.metadata.version("mlx-lm")
        except importlib.metadata.PackageNotFoundError:
            self.skipTest("Requires Apple Silicon and mlx-lm 0.32.2")
        self.assertEqual(version, "0.32.2")
        import mlx.core as mx
        from mlx.utils import tree_flatten
        from mlx_lm.models.gemma4_text import Model, ModelArgs
        from mlx_lm.utils import load_model

        mx.set_default_device(mx.cpu)
        config = build_text_only_config({"text_config": {
            "model_type": "gemma4_text",
            "hidden_size": 16, "intermediate_size": 32, "vocab_size": 32,
            "num_hidden_layers": 2, "num_kv_shared_layers": 0,
            "num_attention_heads": 2, "num_key_value_heads": 1,
            "head_dim": 8, "global_head_dim": 8,
            "hidden_size_per_layer_input": 0, "layer_types": ["sliding_attention", "full_attention"],
        }})
        model = Model(ModelArgs.from_dict(config))
        checkpoint = {
            "model.language_model." + key.removeprefix("model."): value
            for key, value in tree_flatten(model.parameters())
        }
        for prefix in ("vision_tower", "embed_vision", "multi_modal_projector", "audio_tower", "embed_audio", "audio_projector"):
            checkpoint[f"model.{prefix}.embedding_projection.weight"] = mx.ones((2, 2))
        with tempfile.TemporaryDirectory(dir=ROOT) as workspace:
            path = Path(workspace)
            (path / "config.json").write_text(json.dumps(config))
            weights = path / "model.safetensors"
            filtered = {
                normalize_text_tensor_name(key): value for key, value in checkpoint.items()
                if not should_strip_tensor(key)
            }
            self.assertEqual(set(filtered), set(dict(tree_flatten(model.parameters()))))
            projection = "model.embed_vision.embedding_projection.weight"
            mx.save_safetensors(str(weights), filtered | {projection: checkpoint[projection]})
            with self.assertRaisesRegex(ValueError, "embed_vision"):
                load_model(path, strict=True)
            mx.save_safetensors(str(weights), filtered)
            load_model(path, strict=True)


class Worker(unittest.TestCase):
    def run_worker(self, payload, proposal, *, sequence_limit=2048, max_tokens=0):
        runtime = types.ModuleType("mlx.core")
        runtime.random = types.SimpleNamespace(seed=lambda _: None)
        runtime.get_peak_memory = lambda: 123456
        mlx_package = types.ModuleType("mlx")
        mlx_package.core = runtime
        mlx_lm = types.ModuleType("mlx_lm")
        sampling = types.ModuleType("mlx_lm.sample_utils")
        sampling.make_sampler = lambda **_: None
        sampling.make_logits_processors = lambda **_: []

        tokenizer = types.SimpleNamespace(
            bos_token="<bos>",
            apply_chat_template=lambda messages, **_: "<bos>" + json.dumps(messages, ensure_ascii=False),
            encode=lambda prompt, **_: list(range(len(prompt))),
        )
        mlx_lm.load = lambda *_args, **_kwargs: (object(), tokenizer)
        observed = {}

        def generate(*_args, **kwargs):
            observed.update(kwargs)
            raw = json.dumps(proposal, ensure_ascii=False)
            yield types.SimpleNamespace(text=raw[:20], generation_tokens=20)
            yield types.SimpleNamespace(text=raw[20:], generation_tokens=len(raw))

        mlx_lm.stream_generate = generate
        args = argparse.Namespace(
            model_path="unused", adapter_path=None, max_kv_size=sequence_limit,
            max_tokens=max_tokens, seed=42, repetition_penalty=1.05,
        )
        out = io.StringIO()
        with patch.dict(sys.modules, {"mlx": mlx_package, "mlx.core": runtime,
                                     "mlx_lm": mlx_lm, "mlx_lm.sample_utils": sampling}):
            with patch("sys.stdin", io.StringIO(json.dumps(payload) + "\n")), contextlib.redirect_stdout(out):
                code = worker.run_sidecar(args)
        return code, [json.loads(line) for line in out.getvalue().splitlines()], observed

    def test_progress_never_includes_unverified_content(self):
        for lang in ("en", "ar"):
            with self.subTest(lang=lang):
                payload, proposal = sample(lang)
                proposal["diagnosis"] = "Severe"
                code, frames, _ = self.run_worker(payload, proposal)
                self.assertEqual(code, 5)
                self.assertEqual([frame["type"] for frame in frames], ["progress", "progress", "error"])
                for frame in frames[:-1]:
                    self.assertEqual(set(frame), {"type", "phase"})
                self.assertNotIn("Severe", json.dumps(frames))

    def test_sequence_budget_truncates_context_and_caps_completion(self):
        payload, proposal = sample("ar")
        payload["quality"]["large_optional_field"] = "x" * 10000
        code, frames, call = self.run_worker(payload, proposal, sequence_limit=1800, max_tokens=20000)
        self.assertEqual(code, 0)
        self.assertEqual([frame["type"] for frame in frames], ["progress", "progress", "final"])
        self.assertLessEqual(len(call["prompt"]) + call["max_tokens"], 1800)
        self.assertLessEqual(call["max_tokens"], 896)
        self.assertEqual(frames[-1]["usage"]["peak_mlx_memory_bytes"], 123456)
        self.assertNotIn("max_kv_size", call)
        code, frames, call = self.run_worker(payload, proposal, sequence_limit=10)
        self.assertEqual(code, 2)
        self.assertEqual(frames[-1]["code"], "prompt_over_budget")
        self.assertEqual(call, {})


class Tools(unittest.TestCase):
    def test_point_one_second_deadline_during_worker_silence(self):
        start = time.monotonic()
        with self.assertRaises(subprocess.TimeoutExpired):
            smoke.run_worker([sys.executable, "-B", "-c", "import time; time.sleep(2)"], "{}\n", 0.1)
        self.assertLess(time.monotonic() - start, 0.5)

    def test_worker_stderr_drains_concurrently(self):
        command = [sys.executable, "-B", "-c", "import sys; sys.stderr.write('x'*200000); print(sys.stdin.read())"]
        code, stdout, stderr = smoke.run_worker(command, "{}\n", 2)
        self.assertEqual((code, stdout.strip(), len(stderr)), (0, "{}", 200000))

    def test_dataset_help(self):
        result = subprocess.run(
            [sys.executable, "-B", str(ROOT / "training/prepare_dataset.py"), "--help"],
            capture_output=True, text=True, check=True,
        )
        self.assertIn("default 0.12", result.stdout)


if __name__ == "__main__":
    unittest.main()
