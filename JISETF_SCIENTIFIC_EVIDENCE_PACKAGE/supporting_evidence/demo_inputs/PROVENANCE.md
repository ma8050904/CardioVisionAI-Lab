# Demonstration inputs

The two bundled JPEGs are unmodified copies of National Eye Institute, National Institutes of Health photographs. Their Wikimedia Commons records identify them as public-domain U.S. government works. Copyright permission and competition display review are distinct. Follow the fair’s policy when showing these images.

| File | Source and attribution | SHA-256 |
|---|---|---|
| NEI_EDA01_proliferative.jpg | National Eye Institute / NIH, EDA01. 1000 × 655. [Source and public-domain record](https://commons.wikimedia.org/wiki/File:Fundus_Proliferative_retinopathy_EDA01.JPG) | Use the packaged checksum manifest or installed runtime JSON. |
| NEI_EDA06_normal.jpg | National Eye Institute / NIH, EDA06. 900 × 630. [Source and public-domain record](https://commons.wikimedia.org/wiki/File:Fundus_photograph-normal_retina_EDA06.JPG) | Use the packaged checksum manifest or installed runtime JSON. |
| 06_dr.JPG | Friedrich-Alexander-Universität Erlangen-Nürnberg, [High-Resolution Fundus Image Database](https://www5.informatik.uni-erlangen.de/research/data/fundus-images/), from the [diabetic-retinopathy source archive](https://www5.informatik.uni-erlangen.de/fileadmin/research/datasets/fundus-images/diabetic_retinopathy.zip). Extract the archive member named exactly `06_dr.JPG`. File omitted from this package. | `d081131db2df8ea12e88804a7a154466826715698e04bcca4a618186dd5e9b4f` |

The two privately scoped regression inputs are the existing `prep_unmodified_640x640.jpg` and `reject_non_retinal_blue.png` from the repository’s `artifacts/ml-service/tests/fixtures/golden_inputs/` folder. Their SHA-256 digests are in `current/installed_runtime_adapter.json`. The public rehearsal used EDA01 and HRF 06_dr through the native file picker. No image was taken with the optical assembly during this audit.
