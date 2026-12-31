# Fox Window

Make a window with your fingers, hold it up to your face, and see what is really there. Or pull strings out of the air and play them.

### [Open it in your browser](https://vignesh-chaturvedi.github.io/fox-window/)

No install and no account. Your video never leaves your device.

[![Two hands open a window in front of a face. Inside it the face turns into a skull, two anime characters, a measured 3D scan, neon tubes, a fox mask, a heat picture, manga and liquid metal](docs/hero.webp)](https://vignesh-chaturvedi.github.io/fox-window/)

The person in these pictures is drawn. With your camera on, it is you.

## How to use it

1. Press **Use my camera**.
2. Hold both hands up and stretch your thumbs and index fingers apart. The space between your four fingertips becomes a window.
3. Touch your hands together and open them again for the next effect.
4. Stretch past both edges to fill the whole picture. Touch your hands together to go back.

5. For music, press **Strings**, then pinch in the air and pull. A string comes out. Let go, and it stays. Flick it to play.

The first time you turn the camera on, the page fetches 10 to 20 MB of trackers. After that your browser has them.

**Photo** and **Record** count down from three, so you have time to get your hands up. Clips come out full size, 4:5 or 9:16, ready to post. With **Beat** you tap along to a song, and the window changes on every beat.

## Play strings in the air

[![Two hands pluck strings that hang in the air. With each note the player and the room turn into another world: a sorcerer, manga, a demon, an X-ray, neon](docs/strings.webp)](https://vignesh-chaturvedi.github.io/fox-window/)

The length of a string is its note: long is low, short is high. Pinch near an end to make it longer or shorter. Choose from five instruments, or have a song put its strings up for you. It shows which one comes next, and waits. With **Play with effects** each string brings a world of its own. Clips are recorded with the sound.

**[How to play](docs/strings.md)** has every hand sign, how long a string is for which note, and seven songs note by note.

## What you can see

| | | |
| --- | --- | --- |
| ![X-ray](docs/effects/xray.webp) **X-ray**<br>Your skull, jaw, ribs and hand bones | ![Sorcerer](docs/effects/sorcerer.webp) **Sorcerer**<br>Silver hair, burning eyes and an endless void | ![Oni](docs/effects/oni.webp) **Oni**<br>Horns, war paint and a blood-red moon |
| ![Scan](docs/effects/scan.webp) **Scan**<br>Your face, measured point by point | ![Kitsune](docs/effects/kitsune.webp) **Kitsune**<br>A fox mask, a shrine and fox fire | ![Manga](docs/effects/manga.webp) **Manga**<br>Pen lines, screentone and speed lines |
| ![Neon](docs/effects/neon.webp) **Neon**<br>Bent glass tubes | ![Thermal](docs/effects/thermal.webp) **Thermal**<br>Like a heat camera, down to a cold nose | ![Chrome](docs/effects/chrome.webp) **Chrome**<br>You, in liquid metal |
| ![The past](docs/effects/past.webp) **The past**<br>You on old film, two seconds ago | ![Code rain](docs/effects/rain.webp) **Code rain**<br>You, made of falling symbols |

What Scan writes next to your face is measured. Only the distance is an estimate, because it depends on your camera's lens. The degrees in Thermal are for show: a normal camera cannot feel heat.

## How it works

- **The window sits exactly on your fingertips.** Each camera picture waits for its own tracking result before it is shown, so the two can never drift apart.
- **The page stays at 60 frames a second** on a MacBook Air M2. The trackers for hands, face and body ([MediaPipe](https://github.com/google-ai-edge/mediapipe)) run in workers of their own.
- **The skeleton is a real one.** Every bone comes from the scans of [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/), an anatomy atlas, and is moved by the points tracked on your face, hands and shoulders. The picture adds up how much bone lies behind each pixel, the way an X-ray does.
- **The anime characters are you.** Both are original designs, drawn as 3D figures in WebGL2 with hard shadows and ink lines. They turn, blink, smile and roar with you, and every joint of their fingers sits on yours. Fill the whole picture to see it.
- **Edges are as sharp as your camera.** The tracker only knows a rough outline of you, so the page refines it against the full picture, down to strands of hair. Everything is drawn at the resolution of your screen.
- **Every sound is made on the spot.** Plucked strings are worked out [as a wave in a loop](https://ccrma.stanford.edu/~jos/pasp/Extended_Karplus_Strong_Algorithm.html), the piano from its overtones, and the hall around them from thousands of echoes. A note starts as soon as the tracker sees your finger cross the string.
- **Nothing is sent anywhere.** The page and its workers refuse every request to another site.

More in the [build plan](docs/plan.md) and the [research](docs/research.md) behind it.

## Run it on your computer

You need [Node](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/vignesh-chaturvedi/fox-window.git
cd fox-window
npm install
npm run dev
```

`npm run check` runs the types, lint and unit tests. `npm run build && npm run test:browser` tests the finished page in Chrome, with a picture of real hands as the camera.

## Add your own effect

An effect is one small file. This is a whole one:

```ts
// src/effects/sunset.ts
import type { EffectKind } from './effect';

export const sunset: EffectKind = {
  id: 'sunset',
  name: 'Sunset',
  hint: 'Warm light',
  needs: [],
  create: () => ({
    shader: `
      vec3 effect(vec2 at) {
        return mix(vec3(0.25, 0.05, 0.30), vec3(1.0, 0.75, 0.40), luma(camera(at)));
      }`,
  }),
};
```

Add it to the list in `src/effects/index.ts`, and put a small square preview in `public/effects/sunset.webp`. If it needs to know where the face, body or outline of the person is, say so in `needs`. [The past](src/effects/past.ts) and [neon](src/effects/neon.ts) are good ones to read next.

## The name

In Japanese folklore, a *kitsune no mado*, or fox's window, is a window made with your fingers that shows what is hidden. In Naoko Awa's story of the same name, a fox dyes a boy's thumbs and index fingers blue, and through them he sees what he has lost. That is why your fingertips turn blue here.

## License

[MIT](LICENSE) for the code. The trackers, the bones, the figure under the anime characters and the title font are by others and keep their own licenses, listed in [NOTICE](NOTICE).
