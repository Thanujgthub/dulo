# Third-party notices

Dulo itself is under the MIT License, see [LICENSE](LICENSE). It contains or builds on the third-party software, models, icons, colors, and backgrounds listed below, as well as the brand marks noted at the end.

## Runtime dependencies (included in packaged releases)

| Component | Version | License | Copyright / Author |
|---|---|---|---|
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | 1.66.8 | MPL-2.0 | Copyright (c) 2026-present, Vanilagy and contributors |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (`@mediapipe/tasks-vision`) | 0.10.35 | Apache-2.0 | The MediaPipe Authors |
| [Koffi](https://github.com/Koromix/koffi) (`koffi` and `@koromix/koffi-*`) | 3.5.1 | MIT | Copyright (c) 2026 Niels Martignène |
| [perfect-freehand](https://github.com/steveruizok/perfect-freehand) | 1.2.3 | MIT | Copyright (c) 2021 Stephen Ruiz Ltd |
| [Electron](https://github.com/electron/electron) | 45.8.2 | MIT | Copyright (c) Electron contributors and GitHub Inc. |

### Mediabunny (MPL-2.0 source availability notice)

Dulo bundles Mediabunny `1.66.8` in executable/minified form (`dist/bundles/mediabunny.min.mjs` and `dist/modules/**/*.js`) unmodified, combined as part of a larger work under the MIT License (permitted under MPL-2.0 Section 3.3; Mediabunny does not attach Exhibit B).

In accordance with Section 3.2(a) of the Mozilla Public License Version 2.0, the Source Code Form of Mediabunny `1.66.8` is available at:

- Upstream repository: <https://github.com/Vanilagy/mediabunny> (tag `v1.66.8`)
- npm package registry: `mediabunny@1.66.8`

The full MPL-2.0 text is included in `node_modules/mediabunny/LICENSE` and at the end of this file.

### MediaPipe Tasks Vision and bundled models

Dulo bundles `@mediapipe/tasks-vision` `0.10.35` (`vision_bundle.mjs`, `wasm/vision_wasm_module_internal.js`, `wasm/vision_wasm_module_internal.wasm`) and two MediaPipe models in `assets/models/`:

- `assets/models/face.tflite` — BlazeFace (short range)
- `assets/models/person.tflite` — Selfie segmenter

Both are copyright The MediaPipe Authors and licensed under the Apache License 2.0. Because `@mediapipe/tasks-vision@0.10.35` ships without upstream `LICENSE` or `NOTICE` files in its npm package, `assets/licenses/mediapipe.txt` includes the Apache License 2.0 text together with the third-party software notices Google published with MediaPipe Tasks Vision 1.5.0.

### Electron and Chromium

Packaged Windows and macOS releases include the Electron runtime (`MIT`) and Chromium (`LICENSES.chromium.html`). Electron's own license and Chromium's complete third-party notices are distributed alongside the application executable in `LICENSE.electron.txt` and `LICENSES.chromium.html`.

## Person in the pictures and the film

The person in the pictures of the README and the website, and in the film, is a render made for Dulo from the Blender Studio [Human Base Meshes](https://download.blender.org/demo/asset-bundles/human-base-meshes/human-base-meshes-bundle-v1.4.1.zip) bundle 1.4.1 (CC0). No real person is shown.

## Icons and colors

### Phosphor Icons

The interface icons in `src/panel.html` and `src/camera.js` are from [Phosphor Icons](https://github.com/phosphor-icons/core), MIT License (`assets/licenses/phosphor.txt`).

```
MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Radix Colors

Accent palette color values (`#3d63dd`) are from [Radix Colors](https://github.com/radix-ui/colors), MIT License (`assets/licenses/radix-colors.txt`).

```
MIT License

Copyright (c) 2021-2022 Modulz
Copyright (c) 2022-Present WorkOS

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Backgrounds (`assets/backgrounds/` and `assets/backgrounds/small/`)

Eleven drawn backgrounds (`black-paper.webp`, `blue-ridge.webp`, `blue-silk.webp`, `deep-blue.webp`, `dusk.webp`, `graphite.webp`, `honey.webp`, `pine-hills.webp`, `sea-glass.webp`, `slate.webp`, `white-silk.webp`) and the selector thumbnails in `assets/behind/` were created for Dulo (MIT).

Fifteen photographic backgrounds and their thumbnails were projected from [Poly Haven](https://polyhaven.com/license) panoramas under **CC0 1.0 Universal** (`https://creativecommons.org/publicdomain/zero/1.0/`), cropped, graded, and softened where needed (`assets/licenses/backgrounds.txt`):

- `first-light.webp` — *Ivy Beach Dawn* by Jarod Guest, Dimitrios Savva, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/ivy_beach_dawn>)
- `lake-sunset.webp` — *Qwantani Sunset* by Greg Zaal, Jarod Guest, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/qwantani_sunset>)
- `high-lake.webp` — *Pizzo Pernice* by Andreas Mischok, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/pizzo_pernice>)
- `rocky-shore.webp` — *Ivy Beach Dunes* by Jarod Guest, Dimitrios Savva, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/ivy_beach_dunes>)
- `morning-fog.webp` — *Kloofendal Misty Morning* by Greg Zaal, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/kloofendal_misty_morning>)
- `window-seat.webp` — *Reading Room* by Greg Zaal, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/reading_room>)
- `white-studio.webp` — *Photo Studio 01* by Sergej Majboroda, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/photo_studio_01>)
- `green-study.webp` — *Photo Studio Loft Hall* by Sergej Majboroda, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/photo_studio_loft_hall>)
- `fireplace.webp` — *Brown Photostudio 03* by Sergej Majboroda, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/brown_photostudio_03>)
- `home-office.webp` — *Poly Haven Studio* by Greg Zaal, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/poly_haven_studio>)
- `brick-loft.webp` — *Photo Studio Loft Hall* by Sergej Majboroda, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/photo_studio_loft_hall>)
- `sun-room.webp` — *Lebombo* by Greg Zaal, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/lebombo>)
- `dark-studio.webp` — *Studio Small 03* by Greg Zaal, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/studio_small_03>)
- `living-room.webp` — *Lythwood Lounge* by Greg Zaal, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/lythwood_lounge>)
- `tall-window.webp` — *Photo Studio Broadway Hall* by Sergej Majboroda, Poly Haven, CC0 1.0 (<https://polyhaven.com/a/photo_studio_broadway_hall>)

*(Note: `green-study.webp` and `brick-loft.webp` are distinct crops/grades from the same Poly Haven panorama; `assets/backgrounds/` contains 26 files in total: 11 drawn + 15 Poly Haven panoramas.)*

## Brand assets and trademarks (not covered by the MIT License)

- **Sign in with Google button graphics** (`assets/google-dark.svg`, `assets/google-light.svg`): Official Google LLC brand assets used solely for the Google OAuth sign-in button in `src/account.js` in accordance with the [Google Sign-In Branding Guidelines](https://developers.google.com/identity/branding-guidelines). All Google trademarks remain the property of Google LLC. If you redistribute a modified build without Google sign-in or branding approval, replace or remove these files.
- **GitHub mark** (`site/v/index.html`): GitHub, Inc. Invertocat mark used solely as a link to the Dulo repository on GitHub.

## Build and test tools (not included in installers)

- `electron-builder` (26.18.0, MIT) — packages the Windows NSIS and macOS DMG installers.
- `playwright-core` (1.66.1, Apache-2.0) — used only for automated tests and generating icon assets (`tools/icons.mjs`).

## Koffi and perfect-freehand (MIT License)

```
MIT License (Koffi)

Copyright (C) 2026  Niels Martignène <niels.martignene@protonmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
```

```
MIT License (perfect-freehand)

Copyright (c) 2021 Stephen Ruiz Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Apache License 2.0

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS
```

## Mozilla Public License Version 2.0

See `node_modules/mediabunny/LICENSE` or <https://mozilla.org/MPL/2.0/>.
