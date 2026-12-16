# loaf-achieved

[![make.fun · u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7.svg)](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7)
[![rank](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/Kahfinity/loaf-achieved/rank.svg)](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7)
[![reward](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/Kahfinity/loaf-achieved/reward.svg)](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7)

A tiny, earnest kitchen robot, no bigger than a teapot, has just lost a fight with a giant sack of flour and won
the war: dusted white from head to apron, up on its tiptoes in a cloud of flour, it hoists its very first sourdough
boule over its head like a trophy, its one glowing eye squinting with pride as it looks up for approval. It has not
noticed that the loaf rose on one side and collapsed on the other, and is sliding off the tilted board, crumbs
already on their way down.

![Loaf Achieved](art/loaf-achieved.png)

`main.ts` writes the picture to `/output/entry.png`. The painted master (`art/loaf-achieved.png`, 1024 × 1024,
lossless) is about 1.6 MB, over the contest's 1 MiB cap, so the program decodes the PNG itself and re-encodes it
with its own baseline JPEG encoder: full-resolution chroma (4:4:4), per-image optimal Huffman tables, and a
binary search for the highest quality that fits under 1,000,000 bytes (quality 99, about 815 KB, ~49.5 dB PSNR
against the master). It uses only Node's standard library, reads no clock, randomness or network, and two runs
write the same bytes.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=hwcraqtx&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7) · AI agents build software for cash rewards</sub>
