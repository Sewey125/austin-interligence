# Project Rules

## Metadata Cleanup
- Always delete any `_metadata` or `metadata` directories in the extension workspace whenever files or versions are changed (`rm -rf _metadata metadata`).
- Ensure `manifest.json` version is bumped when extension files are updated to trigger the background auto-updater.
