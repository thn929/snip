# The design choices behind Snip

Snip puts a distinctive visual identity around a compact, practical tool, then
spends much of its polish on how that tool responds to your hands. To carry its
design into another app, preserve those priorities along with the colors and
corners. A recolored stock interface would miss much of what makes it feel like
Snip.

This is a reading of the choices visible in the app and its revision history.
“Generic AI design” below means the familiar template of gradient branding,
oversized headings, repeated cards, spacious dashboard sections, and decorative
entrance animations. It is a comparison to that pattern, not a claim about every
AI-built app. The exact implementation values live in
[the agent reference](design-system.md).

<div class="example">
<h3>The actual editor at phone size</h3>
<div class="shot-pair">
<figure><a href="assets/design/cut.png"><img src="assets/design/cut.png" alt="Snip Cut mode with olive controls and a pale tinted workspace" loading="lazy"></a><figcaption>Light Wasabi. The brand, selected tool, options, handles, and workspace use related colors. Tap any screenshot to view it full size.</figcaption></figure>
<figure><a href="assets/design/dark.png"><img src="assets/design/dark.png" alt="Snip Redact mode in dark Wasabi with olive surfaces and bright selected controls" loading="lazy"></a><figcaption>Dark Wasabi. Backgrounds and text change together; the hue remains recognizable. This is a different editing state, shown to illustrate the palette.</figcaption></figure>
</div>
</div>

## The color belongs to the whole interface

Wasabi reaches into the backgrounds, text, separators, selected controls, and
workspace. Even the dark theme has an olive cast. That gives the app a coherent
color atmosphere instead of placing one bright brand color on a neutral template.
The other palettes follow the same approach: changing a theme changes a family
of related colors.

There is also a deliberate difference between the vivid launcher tile and the
quieter working interface. The icon can announce itself; the editor needs to sit
behind the screenshot for longer stretches of use.

The history makes this choice particularly concrete: Cool Blue was replaced as
the default by Wasabi, and the illustrated Sawtooth icon was replaced by the
Bright Wasabi wordmark. That is more specific than choosing a fashionable accent.

For another app, choose a complete palette with a recognizable character. Keep
the strongest color selective enough that the working surface remains comfortable.

<div class="example" id="palette-example">
<h3>Try a complete palette</h3>
<p>Change the palette and appearance below. This small specimen uses Snip's actual color values and control geometry; its labels are illustrative.</p>
<div class="controls"><label>Palette <select id="palette-select"><option value="wasabi">Wasabi</option><option value="persimmon">Persimmon</option><option value="cool-blue">Cool Blue</option><option value="jade">Jade</option><option value="plum-noir">Plum Noir</option></select></label><label>Appearance <select id="appearance-select"><option value="light">Light</option><option value="dark">Dark</option></select></label></div>
<div class="specimen" id="palette-specimen"><span class="wordmark">snip</span><div class="segments" aria-label="Example tools"><button aria-pressed="true">Cut</button><button aria-pressed="false">Crop</button><button aria-pressed="false">Redact</button></div><div class="work-area">The workspace has its own related shade.</div><button class="primary" id="specimen-apply">Apply edit</button><div class="token-strip" aria-label="Palette token colors"></div><p class="feedback" id="specimen-feedback" role="status"></p></div>
</div>

## The brand has personality while the controls stay familiar

The lowercase serif wordmark supplies a small, recognizable signature. The
working controls use the device's familiar sans-serif type, straightforward
labels, and simple outline icons. The identity does not depend on making every
heading or button typographically unusual.

This differs from the oversized display typography often used to make a generated
page look designed at first glance. Snip's brand occupies a modest header; most
of the screen is available for the actual activity.

For another app, give the identity one clear place to live, then let the controls
be easy to read. Repeating the distinctive font everywhere would change the balance.

## Soft shapes contain a compact interface

Rounded controls, larger rounded groups, and softer panel corners give the
interface its shape. But the layout stays compact: tools share rows, related
choices sit together, and borders separate areas without turning each one into
a raised card. Shadows mainly identify things floating above the workspace.

The softer corners were an explicit revision in the archive. They coexist with
small labels and efficient spacing, so “soft” here does not mean oversized or
full of empty space.

For another app, preserve the distinction between a control, a group, and a panel.
Use space to clarify relationships. Avoid adding a separate rounded card around
every piece of information just because that is an easy layout to generate.

<div class="example">
<h3>Same task, different design priorities</h3>
<div class="comparison">
<div><h4>Illustrative generated-template pattern</h4><div class="stock"><span class="badge">YOUR CREATIVE WORKSPACE</span><strong>Transform your screenshots.</strong><div class="mini-card">A card around every tool</div><div class="mini-card">Another card for another action</div><button type="button" disabled>Get started</button></div></div>
<div><h4>Snip's working vocabulary, reconstructed</h4><div class="specimen"><span class="wordmark">snip</span><div class="segments"><button aria-pressed="true">Cut</button><button aria-pressed="false">Crop</button></div><div class="work-area">Room for your image</div><button class="primary" type="button" disabled>Cut</button></div></div>
</div>
<p>This is a diagrammatic comparison, not an earlier Snip design or the result of testing another generator. Notice where space and emphasis go: introduction and containers on the left; grouped controls and working space on the right.</p>
</div>

## Controls appear where they are useful

The four main tools remain visible. Their options occupy a drawer that can be
pulled away to recover room for the image. The Fit control was moved out of Help
and into the workspace, then made contextual. These changes suggest a consistent
priority: make the activity accessible while keeping supporting controls from
permanently taking over the screen.

This is a different kind of simplicity from removing labels or hiding everything
behind icons. Snip keeps words for important choices and uses progressive detail
for the options underneath them.

For another app, decide which choices deserve constant visibility and which
belong to the current task. Copy that reasoning rather than copying the editor's
exact arrangement.

<div class="example">
<h3>Grouped choices and temporary surfaces</h3>
<div class="shot-pair">
<figure><a href="assets/design/crop.png"><img src="assets/design/crop.png" alt="Crop mode with aspect ratio options grouped above the image" loading="lazy"></a><figcaption>Crop ratios sit directly under the selected tool. The image remains the largest area.</figcaption></figure>
<figure><a href="assets/design/menu.png"><img src="assets/design/menu.png" alt="Snip navigation menu floating over the editor" loading="lazy"></a><figcaption>The menu uses a shadow because it floats above the work. Ordinary controls rely on fill and borders.</figcaption></figure>
</div>
</div>

## Motion shows a physical event

The cut animation is the clearest expression of the design. A strip leaves the
image, then the remaining pieces close the gap. The archive records a revision
from fading the removed content to this sequential movement. The order matters:
you can follow the removal and the joining as two parts of one action.

Elsewhere, a drawer follows a pull, zoom resists its limit and settles back, and
a redaction's editing outline briefly squashes on release. The opaque redaction
itself stays still. These are specific responses to manipulation, with different
behavior for different objects.

The contrast with generic decorative motion is the connection to the action.
A page full of staggered fade-ins would add movement, but would not reproduce
this quality. At the same time, the redaction settle shows that Snip allows a
little pleasure beyond the minimum needed to explain a state change.

For another app, animate what the person just acted on. Preserve direct tracking
while their finger is down, and give release or completion an appropriate response.

<div class="example">
<h3>Watch the order of a cut</h3>
<video id="cut-video" controls playsinline preload="metadata" poster="assets/design/cut.png" aria-label="Silent recording of a strip leaving the screenshot before the remaining image joins"><source src="assets/design/cut-motion.mp4" type="video/mp4"></video>
<button class="replay" id="replay-cut" type="button">Replay cut</button>
<p>Actual editor recording, at normal speed. The strip slides away first; the retained pieces then close the gap. Playback is manual and has no sound.</p>
</div>

## Touch feedback is part of the finish

Haptics acknowledge selection, grabbing, reaching an edge, applying an edit, and
deleting. The small vocabulary distinguishes a tick from a confirmation and a
deletion. Multiple revisions expanded and made this feedback more consistent,
including the latest haptic change in the current repository.

That investment matters because a static screenshot cannot show it. A design can
match Snip's colors and still feel unfinished if controls do not respond with the
same care. The same applies to the precision magnifier, elastic panning, and
attention to avoiding Fit-button flashes during drawer changes.

For another app, specify what a tap, drag, boundary, and completion should feel
like. Haptics should mark meaningful events and remain optional on devices that
cannot provide them.

<div class="example">
<h3>Three kinds of tactile punctuation</h3>
<div class="haptic-buttons"><button data-haptic="tick" type="button">Selection tick</button><button data-haptic="confirm" type="button">Edit confirmation</button><button data-haptic="delete" type="button">Delete feedback</button></div>
<p class="feedback" id="haptic-feedback" role="status">These buttons try Snip's browser vibration patterns. Actual Android app feedback uses native OS effects.</p>
<p>Many browsers, including iPhone browsers, do not provide web vibration. Text confirms which event was requested; silence on the phone does not represent Snip's native Android feel.</p>
</div>

## Handmade details belong to the work

Paper-tear and zigzag seams make a cut visible. Straight marker and scribble
redactions let a mask look drawn. Their irregularity is localized to the image
being edited; the controls around it remain orderly.

This provides a useful boundary for carrying the style elsewhere. Snip does not
need a paper texture behind every panel or hand-drawn icons throughout its menus.
The material references are strongest where they relate to the task itself.

For another app, look for a relevant place to introduce character. Do not assume
that matching Snip means decorating unrelated screens with torn edges or scribbles.

<div class="example">
<h3>Expressive output within orderly controls</h3>
<div class="shot-pair">
<figure><a href="assets/design/redact.png"><img src="assets/design/redact.png" alt="Redaction tool with Solid, Straight and Scribble previews and an opaque selected mask" loading="lazy"></a><figcaption>The material styles are choices for the edited image. Selection handles remain regular and precise.</figcaption></figure>
<figure><a href="assets/design/settings.png"><img src="assets/design/settings.png" alt="Settings bottom sheet with appearance buttons and five palette choices" loading="lazy"></a><figcaption>Settings stays geometrical and orderly. The palette swatches carry the color variety without adding decorative textures.</figcaption></figure>
</div>
</div>

## The writing sounds like a person who made a useful thing

The About screen calls Snip “A toy tool I made for myself” and explains the
specific screenshot frustration that prompted it. It acknowledges an existing
app that already solves the problem. Working labels are equally direct: Cut,
Crop, Save PNG, Share.

That voice differs from launch-page promises about transforming a workflow or
unlocking creativity. The writing gives the tool a human scale and makes concrete
claims about what happens to your image.

For another app, name the task plainly and explain consequences when useful.
Keep personal writing specific to the actual maker and product; copying Snip's
casual sentences verbatim would turn the voice into another template.

## History anchors

These commits support the examples above. The broader principles are an
interpretation of the resulting design, rather than recorded statements of intent.

| Repository | Commit | Relevant choice |
| --- | --- | --- |
| `snip-archive` | `9dc1721` | Softer control, group, and panel corners |
| `snip-archive` | `3813dc8` | Wasabi default and Bright Wasabi wordmark icon |
| `snip-archive` | `f7f3e61`, `9709db7` | Fit moved into the workspace and made contextual |
| `snip-archive` | `c002a2c`, `65e8572` | Collapsible drawers, elastic zoom, animated drawer refit |
| `snip-archive` | `b1d6b89` | Precision magnifier and elastic edge-centered panning |
| `snip-archive` | `7068a8e` | Sequential cut animation and edit haptics |
| `snip-archive` | `7a23554`, `02c8735` | Tactile controls and consistent tool/option haptics |
| `snip` | `844c0e2` | Refined scribble redactions and tap deselection |
| `snip` | `507dff0` | More consistent action haptics |
| `snip` | `c24e075` | More specific personal copy about the app's origin |

Inspect an archived change with `git -C ../snip-archive show <commit>`; inspect
a current-repository change with `git show <commit>`.
