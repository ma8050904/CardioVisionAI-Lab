# CardioVisionAI: Preservation Manifest

## Snapshot Information
- **Creation Timestamp**: 2026-10-10T01:13:15+03:00
- **Backup Directory**: `/Users/mohammedalshourati/CardioVisionAI_Backups/preservation_snapshot_20261010_011000/`
- **Access Permissions**: `0700` (Owner read/write/execute only)
- **Sensitive File Protection**: `.env`, key, and secret files secured with `0600` permissions.

## Preserved Artifacts
1. **Full Repository Git Bundle**:
   - `repo_head.bundle` (59.54 MB)
   - Contains entire git commit history up to HEAD `cf59bebe33d8da3a44f0c69c5b37aeddbcd6ade0`.
2. **Git Status & Logs**:
   - `git_status_porcelain.txt` (Full machine-readable status)
   - `git_status_verbose.txt` (Human-readable branch status)
   - `git_head_info.txt` (HEAD commit details and diffstat)
3. **Diffs & Patches**:
   - `git_diff_unstaged.patch` (All unstaged tracked file modifications)
   - `git_diff_staged.patch` (All staged tracked file modifications)
4. **Change Classification Lists**:
   - `deleted_files.txt` (79 deleted tracked paths)
   - `modified_files.txt` (38 modified tracked paths)
   - `untracked_files.txt` (128 untracked paths)
5. **Full Working Tree Backup**:
   - `working_tree_files/`
   - Total files backed up: 3,948 files (418.02 MB)
   - Excluded reproducible runtime build caches (`node_modules`, `.venv`, `.mypy_cache`).
   - Included all project source code, attached models (`best.pt`, `final_model.pth`, etc.), config, logs, and assets.
6. **Integrity Manifest**:
   - `SHA256_MANIFEST.txt` (Complete SHA-256 hash list for all 3,948 files)
   - Verified check: 3,948 verified, 0 failures.

## Recovery Procedures
To restore the repository state if needed:
```bash
# 1. To inspect or restore a specific file:
cp /Users/mohammedalshourati/CardioVisionAI_Backups/preservation_snapshot_20261010_011000/working_tree_files/<rel_path> ./<rel_path>

# 2. To restore git state to baseline:
git apply /Users/mohammedalshourati/CardioVisionAI_Backups/preservation_snapshot_20261010_011000/git_diff_unstaged.patch

# 3. To verify integrity against manifest:
sha256sum -c /Users/mohammedalshourati/CardioVisionAI_Backups/preservation_snapshot_20261010_011000/SHA256_MANIFEST.txt
```
