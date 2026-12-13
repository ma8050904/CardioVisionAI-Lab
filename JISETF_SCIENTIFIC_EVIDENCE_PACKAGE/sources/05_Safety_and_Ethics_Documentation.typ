#import "style.typ": *
#show: document.with("05", "Safety and Ethics Documentation", "Investigational retinal image analysis and retrospective associations")

#banner(caution: true)[Scope is software research and demonstration with existing images. The audit located no signed project SRC or IRB determination, participant consent, regulatory clearance, ethics approval, optical-exposure report or clinical deployment authorization for the integrated system. Availability of a published dataset is evidence of its origin and does not establish the student project’s approvals. [E14, E19, E22–E27]]

= Safety controls and residual risks

#tab("1", [Observed or source-verified controls], (1.07fr, 1.74fr, 1.5fr), ([Risk], [Implemented control], [Residual limitation]), (
  ([Unreadable or non-retinal image], [Independent RGB fundus interpretability check can hard-reject. EyeQ warnings and pass-through status can coexist.], [Reject classification by EyeQ is nonblocking. A cropped or low-quality image can receive downstream research outputs.]),
  ([Unreliable AVR], [Check disc geometry, complete enough Zone B and at least six qualifying arteries and veins. Emit reason and null numeric value on abstention.], [Reported accuracy uses mask-derived references. Suitability for individual clinical interpretation is unestablished.]),
  ([Misreading association], [Keep the prospective field null and display retrospective association context. No horizon or event follow-up is defined.], [A percentage-formatted association can still be read as personal risk. The clinician reviews context and wording.]),
  ([Report overreach], [Stripped input, JSON validation, limited references, output checks and deterministic fallback. The image is handled by native inference.], [Accepted reports used unsupported normal-range language and ambiguous cardiovascular risk wording. The original staging tests also had unresolved failures.]),
  ([Model/file tampering], [Native manifest startup verifies sizes and SHA-256, and strict codesign check passed on this copy.], [Hashes identify fixed bytes. Separate provenance, access control and medical validation remain necessary.]),
), evidence: [E01, E08, E10–E13, E17–E18])

Human review means checking image usability and predicted output against accepted clinical reference information before making any decision. Model scores, lesion overlays and generated text are research artifacts. No absence of boxes establishes that the eye is normal. A Grad-CAM highlights model attention. It has no independent lesion-verification role. Clinician review remains necessary for interpretive/report wording, and for any referral or follow-up decision. [E10, E17]

#pagebreak()
= Data origin, use and retention

#tab("2", [Provenance, terms and evidence limits], (1.05fr, 2.95fr), ([Asset], [Provenance and permitted-scope record]), (
  ([EyeQ and EyePACS], [EyeQ reannotates EyePACS and identifies a CC BY-NC-SA 4.0 license for its code. Source images are obtained through the EyePACS/Kaggle competition. Verify the source terms before redistribution. No source images are included here.]),
  ([FGADR], [The original project requests attribution to Yi Zhou et al. No basis for downstream redistribution of the original masks or photos was established in the retained files.]),
  ([RET-Amrita], [IBIA lists the dataset. The checkout contains research features and archived OOF predictions. It lacked project-specific data-use paperwork and biological linkage. Only aggregate results and provenance are included in this package.]),
  ([HRF-AV, LES-AV, RITE], [Public source pages for HRF, A/V labels, LES-AV and RITE/DRIVE are available. Retain source-specific citations and confirm display/reuse terms. HRF 06_dr is identified by source and hash, with no copy bundled.]),
  ([VascX and YOLO], [VascX disc source and local derivative use the pinned Eyened asset marked CC BY-NC 4.0. YOLO11x is an external weight artifact; source training and redistribution rights remain to be verified.]),
  ([MedGemma and demo images], [MedGemma weights are separately subject to Google HAI-DEF model terms. NEI public-domain examples EDA01 and EDA06 include attribution and original bytes. Arena display rules remain applicable.]),
), evidence: [E01–E04, E09, E12, E14, E21, E25–E27])

The normal upload and configured local report workflow can be performed with external provider credentials absent. The gateway sends stripped data to the local sidecar, with no raw image or image overlay in that payload. Optional provider-backed interactions and LAN support change the data boundary. The demonstration uses loopback and does not open these provider workflows. [E12–E14, E17]

Local reports contain results and may contain rendered overlays. Report JSON uses AES-256-GCM at rest and token-based readback. Capture intake can write original JPEGs and metadata separately. The audit found no evidence that capture files receive the same application-layer encryption as report files. Pairing and SHA-256 protect access and integrity features; the LAN HTTP design itself does not provide transport encryption. In a deployment study, specify acceptable networks, minimization, access, key custody, backups, retention and deletion before using private images. [E13–E14]

#pagebreak()
= Optical safety and fair review

*Optics and setup.* The documented design pairs a phone camera with the oDocs adapter and 20D lens. The integration’s illumination power, spectral output, exposure duration and geometry under the intended operating protocol were unavailable for verification. Apparatus, software and accessories collectively determine exposure conditions. Any future participant protocol needs a qualified assessment against the applicable instrument standard and device instructions. ISO 15004-2:2024 is a reference point for light hazard protection and the applicable instrument-specific standard takes precedence where relevant. No compliance claim is supported for this assembly. [E14, E27]

*Participant research.* The current audit added no human interaction, recruitment, patient acquisition or medical intervention. Further live-use testing would require the Adult Sponsor and fair to determine the appropriate review route in advance. ISEF human-participant rules require prior IRB approval for covered interactions and include limits on student medical procedures, consent and assent. A qualifying secondary-data exemption depends on how the data were obtained and whether the source and identity protections meet the rules. Obtain the fair’s determination for the project’s actual methods and retain written provenance. [E24]

*Competition and documentation.* JISETF’s 2027 guidance allows disclosed AI assistance subject to student ownership. ISEF requires independent student work and disallows generative AI writing the official research plan, poster or abstract. This package was prepared by OpenAI Codex as an audit and study resource on 10 December 2026. Student-authored competition materials and supporting disclosures should follow the fair’s guidance, including graphics source credits and display review. [E24]

#tab("3", [Evidence the student and sponsor should locate], (1.35fr, 2.8fr), ([Item], [Availability in audited materials]), (
  ([Original plan, signatures and scope determinations], [Original signed plan, project-specific SRC/IRB or exemption document, participant recruitment materials and consent records were unavailable.]),
  ([Images and licensing], [Public source attributions confirmed for the two NEI demo inputs. Dataset-specific display approvals and records for restricted or transferred material require confirmation.]),
  ([Medical and optical evidence], [No current evidence of clinical deployment authorization, prospective validation, signed clinician agreement study or measured optical-exposure certification of the complete apparatus.]),
))
