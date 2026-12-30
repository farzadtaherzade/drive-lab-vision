# Drive Lab Vision

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Drive a 30 × 30 cm simulated rover around a repeatable urban course. Follow a camera frame and a LiDAR scan through the C++ detector to see why the rover turns, slows or stops.

| Start here | What you’ll find |
|---|---|
| [Learning guide](LEARNING.md) | Hands-on lessons with predictions, worked examples and checks. Start with a ten-minute drive. |
| [Illustrated project reference](PROJECT.md) | Setup, dashboard, maps, sensor formats, algorithms, test results and limitations. |
| [راهنمای یادگیری فارسی](LEARNING.fa.md) | تمرین‌های مرحله‌به‌مرحله از تصویر دوربین تا فرمان و ترمز |
| [یادداشت‌های فنی فارسی](engine.md) | جزئیات فنی و نتایج تاریخی نسخه‌های قبلی |

## Iran Open 2026 vision proposal

[پیشنهاد فارسی (PDF)](docs/vision/Vision-Proposal.fa.pdf) · [نسخهٔ HTML](docs/vision/Vision-Proposal.fa.html) · [بودجهٔ قابل ویرایش (Excel)](docs/vision/Vision-Budget.xlsx)

The proposal covers the planned physical rover. The simulator runs independently of that hardware.

## Start locally

From the project directory on Linux, run `./run.sh` with a C++20 compiler and Python 3 installed. Open [Drive Lab](http://127.0.0.1:8765) and keep the terminal open. Press Ctrl+C there to stop the server. You can also open [index.html](index.html) directly for the JavaScript version.

![Simulated LiDAR returns around the four-wheel rover](docs/rover.png)

The white marks are returns from painted ground. Blue dots trace the road surface. Press **Space** and use **Step** to inspect one tenth of a simulated second at a time.

This is a simulation for learning. [PLAN.md](PLAN.md) describes proposed extensions, including C++ training.

## Contributing

Issues and pull requests are welcome. Please keep changes focused and describe what you changed and how you verified it.

## License

Released under the [MIT License](./LICENSE) © 2026 Farzad Taherzade.
