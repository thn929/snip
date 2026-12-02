# Rendering the design guide

`docs/design-choices.md` is the prose source. This directory supplies its private
browser presentation and interactive examples. `docs/design-system.md` is rendered
as a separate technical reference. Screenshots and the silent cut recording live
in `docs/assets/design/`; they show the current editor using its bundled sample.
The comparison panels are explanatory reconstructions, not historical versions.

Install the optional Markdown renderer without changing application dependencies:

```sh
python3 -m pip install --target .local/design-tools markdown
python3 scripts/build-design-guide.py
```

Default output is ignored `.local/design-guide/`. To update the existing private
preview, read the runtime path from `.local/preview.json` and pass its
`web/design-guide` subdirectory to `--output`. The server and Tailscale mapping
already serving that runtime can remain running. Open `/design-guide/` and reload.
Do not put generated guide output into `web/` or the public website build.

The renderer copies only source files explicitly linked by the technical
reference, along with guide assets. It does not serve the checkout. Guide controls
have no backend or persistence. Video playback is manual. Vibration examples use
the browser fallback patterns and cannot reproduce native Android effects.
