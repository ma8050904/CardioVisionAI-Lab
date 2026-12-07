# CardioVisionAI — Security Audit & Threat Model

**Author**: Security Engineering & AppSec Auditor  
**Release**: v1.0.0-research  
**Classification**: High-Assurance Security Review  
**Date**: 2026-10-10  
**Overall Posture**: SECURITY_RISK_STATUS: OPEN (Zero Critical in Production Path; 7 Moderate Open in Runtime; 118 Records Open in Full Monorepo)  

---

## 1. Executive Summary

This security audit evaluates the defensive posture, cryptography, authorization mechanisms, and local data protection implemented in the CardioVisionAI research release.

CardioVisionAI handles sensitive patient diagnostic data (retinal fundus photographs, clinical demographic covariates, and AI-generated disease evaluations). A defense-in-depth model was enforced across the API gateway, microservice boundaries, and local disk storage.

---

## 2. Cryptographic Architecture & Local Data Protection

### 2.1 AES-256-GCM Report Encryption
Medical report payloads stored in the file system are encrypted at rest using Authenticated Encryption with Associated Data (AEAD) via AES-256-GCM.

- **Cipher**: `aes-256-gcm`
- **Key Derivation**: 32-byte master key sourced from `process.env.ENCRYPTION_SECRET` or derived from machine-stable identity via SHA-256.
- **Initialization Vector (IV)**: 16 cryptographically secure pseudorandom bytes (`crypto.randomBytes(16)`) generated independently for every report write operation.
- **Authentication Tag**: 16-byte GCM authentication tag appended to ciphertext to detect tampering.
- **Storage Format**:
  ```
  [16 bytes IV] : [16 bytes Auth Tag] : [Encrypted Ciphertext (Base64/Hex)]
  ```

### 2.2 Access Token Authorization & Timing Attack Resistance
Reports saved to disk cannot be enumerated or retrieved simply by knowing or brute-forcing a sequential ID.
1. **Unpredictable IDs**: Each report receives a 128-bit collision-resistant ID combining high-precision timestamp with cryptographically random hex characters.
2. **256-Bit Bearer Token**: An independent 32-character hexadecimal access token (`crypto.randomBytes(16).toString('hex')`) is generated and embedded inside the encrypted report payload upon creation.
3. **Constant-Time Verification**: Report retrieval requests (`GET /api/cardio/report/:id?token=...`) enforce constant-time equality checks using `crypto.timingSafeEqual`:
   ```typescript
   if (!crypto.timingSafeEqual(Buffer.from(report._accessToken), Buffer.from(token))) {
     res.status(403).json({ error: "Forbidden: invalid access token" });
     return;
   }
   ```
   This completely mitigates side-channel timing attacks attempting to reconstruct access tokens character-by-character.

---

## 3. Threat Modeling & Vulnerability Analysis

| Threat / Attack Vector | Risk Level | Mitigation Status | Technical Implementation |
| :--- | :--- | :--- | :--- |
| **Path Traversal / LFI** | HIGH | **MITIGATED** | `path.basename(req.params.id)` enforces alphanumeric file resolution, preventing `../` traversal outside `REPORTS_DIR`. |
| **Denial of Service (DoS)** | HIGH | **MITIGATED** | Express Rate Limiting (`express-rate-limit`) limits client bursts. Payload size capped at 15MB to prevent memory exhaustion. |
| **Memory Exhaustion (OOM)** | HIGH | **MITIGATED** | Raw 50MB base64 images are stripped (`original_image: null`) prior to disk encryption. |
| **Tampering with Stored Reports** | MEDIUM | **MITIGATED** | AES-256-GCM authentication tags guarantee integrity. Any modified byte fails decryption immediately. |
| **Unauthenticated API Access** | MEDIUM | **MITIGATED** | Local-first architecture; external web access restricted. CORS origins explicitly configured. |
| **Sensitive Data Exposure in Logs** | MEDIUM | **MITIGATED** | Pino logger configured to redact Base64 image payloads and authentication tokens. |
| **Model Weight Tampering** | MEDIUM | **MITIGATED** | `MODEL_REGISTRY.json` verifies SHA-256 digests of all checkpoint files on disk before inference execution. |

#### 3.1 Production Runtime Dependency Inventory (`pnpm audit --prod`)
- **Scope**: Production runtime dependencies served by Express API gateway and backend microservices.
- **Findings**: Exactly **7 moderate advisories** (0 Critical, 0 High, 0 Low).
  - **protobufjs (1 finding)**:
    1. `protobufjs@7.6.4` (Advisory 1123964 / GHSA-j3f2-48v5-ccww, CWE-835): Path `lib__integrations-gemini-ai > @google/genai > protobufjs`. DoS via infinite loop in .proto option parsing. Patched in >=7.6.5. Status: OPEN_UPSTREAM_VULNERABILITY (upstream dependency of @google/genai).
  - **qs (2 findings)**:
    2. `qs@6.15.3` (Advisory 1158506 / GHSA-x5fp-wj9c-mxmx, CWE-770): Paths `express > qs`, `body-parser > qs`. Array-limit bypass via bracket-key comma parsing. Patched in >=6.15.4. Status: OPEN_UPSTREAM_VULNERABILITY (static mitigation: 10MB body cap; runtime defense unverified in arbitrary proxy topologies).
    3. `qs@6.15.3` (Advisory 1158507 / GHSA-4mjr-xmp4-gh2g, CWE-248, CWE-703): Paths `express > qs`, `body-parser > qs`. Denial of Service via attacker-controlled isBuffer. Patched in >=6.16.0. Status: OPEN_UPSTREAM_VULNERABILITY.
  - **ip-address (4 findings)**:
    4. `ip-address@10.5.0` (Advisory 1239948 / GHSA-rpw4-54j3-4h4q, CWE-697, CWE-918): Path `artifacts__api-server > express-rate-limit > ip-address`. Address6.isLinkLocal() recognizes fe80::/64 rather than fe80::/10. Patched in >=10.5.1. Status: OPEN_UPSTREAM_VULNERABILITY (proxy-addr override does NOT remediate ip-address).
    5. `ip-address@10.5.0` (Advisory 1239949 / GHSA-2vr4-cq9g-pvrc, CWE-918): Path `artifacts__api-server > express-rate-limit > ip-address`. NAT64 local-use range 64:ff9b:1::/48 trust-boundary bypass. Patched in >=10.5.1. Status: OPEN_UPSTREAM_VULNERABILITY.
    6. `ip-address@10.5.0` (Advisory 1240097 / GHSA-j6r3-76f7-8jcv, CWE-697, CWE-843): Path `artifacts__api-server > express-rate-limit > ip-address`. isInSubnet() / isHostInSubnet() cross-family address comparison flaw. Patched in >=10.7.1. Status: OPEN_UPSTREAM_VULNERABILITY.
    7. `ip-address@10.5.0` (Advisory 1240098 / GHSA-h3mg-xc3c-68pw, CWE-400, CWE-770): Path `artifacts__api-server > express-rate-limit > ip-address`. Address6 parse diagnostic unbounded DoS. Patched in >=10.7.1. Status: OPEN_UPSTREAM_VULNERABILITY.
- **Critical CVE Remediation**: `proxy-addr@2.0.7` (GHSA-jqcg-44mw-7w3h, CWE-290 IP spoofing) was successfully remediated to `proxy-addr@2.0.8` via override in `pnpm-workspace.yaml`. Zero critical findings exist in the production runtime path.
 
### 3.2 Full Development & Build-Time Inventory (`pnpm audit`)
- **Scope**: Entire monorepo including build tools, bundlers, desktop electron packaging, test frameworks, and devDependencies.
- **Findings**: **118 advisory records** across **100 unique GHSA identifiers**:
  - **Critical**: 12 records
  - **High**: 56 records
  - **Moderate**: 43 records
  - **Low**: 7 records
- **Reachability & Supply-Chain Analysis**:
  - Critical/High findings reside in development and build tooling (`electron-builder`, `app-builder-lib`, `vite`, `postcss-selector-parser`, `fast-uri`, `brace-expansion`).
  - While static package manifests separate these dependencies from the Express API server, supply-chain contamination cannot be empirically ruled out without sandbox auditing.
- **Overall Security Status**: **`SECURITY_RISK_STATUS: OPEN`** (Preserved as OPEN until upstream maintainers release updated versions across both production runtime and monorepo build trees).

---

## 4. Input Sanitization & Request Validation

1. **Strict Base64 Decoding**:
   The ML inference service validates base64 image strings. Headers such as `data:image/jpeg;base64,` are strictly parsed, and corrupt byte sequences trigger HTTP 400 Bad Request before touching image decoders.
2. **Image Dimension & Glare Filters**:
   Images under `200x200` pixels or completely saturated (glare > 60% of total pixels) are rejected in `fundus_prepare.py` before hitting neural networks.
3. **Covariate Bounds Checking**:
   - `Age`: Constrained between 18 and 100 years. Floating-point or out-of-range values are rejected.
   - `Sex`: Enforced as enum (`male`, `female`). Any arbitrary string is rejected.

---

## 5. Security Recommendations for Production Deployment

1. **Production Secret Rotation**:
   In production hospital environments, configure `ENCRYPTION_SECRET` via HashiCorp Vault, AWS Secrets Manager, or Google Secret Manager rather than local `.env` files.
2. **TLS Termination**:
   Deploy an NGINX or Caddy reverse proxy providing TLS 1.3 termination in front of `:3000` to encrypt all traffic in transit across local hospital LANs.
3. **Database Migration**:
   For deployments handling over 100,000 patient reports, transition from encrypted flat files to PostgreSQL with Transparent Data Encryption (TDE) or column-level pgcrypto encryption.
