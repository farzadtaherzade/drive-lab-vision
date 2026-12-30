# Drive Lab · Illustrated project reference

[Home](README.md) · [Learning guide](LEARNING.md) · [نتایج و یادداشت‌های فارسی](engine.md)

Drive Lab is a browser simulator for studying lane following, stopping and sensor interpretation on a laptop. A seeded world generates the observations. The driver has to infer the lane and hazards from those observations. The map, object identities and true vehicle pose stay on the simulator side.

**What runs today** — A C++ lane and range estimator, a JavaScript driving loop, a browser fallback, and an optional OpenCV and YOLO inspector. The inspector compares methods on a camera frame. The default rover drives without a neural model. The repository provides capture, inference and evaluation. C++ fine-tuning remains planned work.

[Setup](#setup) · [Architecture](#architecture) · [Controls](#live-controls) · [Camera](#camera-lab) · [Maps](#maps-and-seeds) · [Results](#measured-checks)

## Setup

Run the full simulator on your laptop from the project directory.

```sh
./run.sh
```

Open [Drive Lab](http://127.0.0.1:8765). The launcher builds the C++20 controller and starts a loopback-only Python adapter. Stop with Ctrl+C. It uses the Webots project's existing Python environment and ONNX model read-only. Override them with `PYTHON=/path/to/python LANE_ONNX=/path/to/line_yolov8n_seg.onnx ./run.sh`. The interpreter needs NumPy and OpenCV with DNN for inspection. You can also open **index.html** directly for the JavaScript driver and camera threshold view.

Use Linux with a C++20 compiler and Python 3. Node.js is needed for the headless checks. Run all commands from the project root. With the server running, use the exact loopback address above so the browser selects the native path. The status shows **C++ · 10 Hz** or **Browser · 10 Hz** when there is room in the header.

## Architecture

```text
Seed + course + actors ──► browser sensor simulation
                              │
                 ┌────────────┴───────────────┐
                 ▼                            ▼
     Camera + scan + motion packet       Camera copy
          POST /observe                 POST /inspect
                 │                            │
        server.py → brain.so            perception.py
        lane fit + ranges               OpenCV / YOLO
                 │                            │
                 ▼                            ▼
         lab.js → advance()             Camera overlays
       speed, steering, motion          for inspection
                 │
                 └──► next simulated exposure
```

| File | Responsibility |
|---|---|
| [index.html](index.html), [style.css](style.css) | Dashboard, camera panels, playback and settings |
| [lab.js](lab.js) | Course generation, camera projection, ray casting, sensor packets, driving rules and rendering |
| [urban.js](urban.js), [rover.js](rover.js) | Urban scenery, moving actors, contact tests and rover geometry |
| [server.py](server.py), [brain.cpp](brain.cpp) | Local HTTP adapter and C++ perception entry point |
| [lane.hpp](lane.hpp), [lane.js](lane.js) | Native and browser implementations of the lane estimator |
| [perception.py](perception.py), [evaluate.py](evaluate.py) | Camera inspection and matching detections to projected labels |
| [test.js](test.js) | Headless rendering, replay, route checks and evaluation frame generation |


![3D LiDAR rendered offscreen](docs/rover.png)

*The mast is the LiDAR origin. Each curved blue row comes from rays at one elevation intersecting the ground. White samples follow the paint. The empty area next to the rover is below the steepest beam. The renderer adds the rover body for orientation.*

## Rover scale

The four-wheel rover measures **30 × 30 cm** including its tyres. Wheelbase is 21 cm. Each existing course metre represents 15 cm on the model, so a lane is 58.8 cm wide. Speed, range and offsets on the dashboard use model centimetres. Settings and saved sensor packets keep their original course units. Multiply course distances by 15 for model centimetres. The forward camera is 21.75 cm high and the LiDAR origin is 29.25 cm high.

The rover uses flat faces projected directly into the scene. The former sedan mesh is no longer loaded. The old course measurements and renders are historical. Rebuild the native controller with `./run.sh` after switching to this version so steering uses the shorter wheelbase.

## First drive

1. Start on **Urban 42**. Drag to orbit, scroll to zoom, and use the crosshair to recenter. The dark map follows the car. Expand it or switch to **Track** to see the entire loop. The default **3D LiDAR** view plots actual returns against a dark background with the rover for orientation. White points are paint, blue points are ground and cyan through orange show increasing height. **3D chase** adds the solid world. **Solid** hides the scan.
2. Watch the stop line and the pedestrian. Press Space, then step one tenth of a simulated second at a time. Compare the obstacle distance, lane fit and brake decision. The car follows the through lane, waits for crossing traffic and a lifting barrier, and passes through the tunnel. It never uses the route as a steering target.
3. Disable **Moving obstacles** to isolate the stop sign. Enable **Parked car in lane** to test a permanent obstruction. The controller waits behind it. Manual driving uses the arrow keys. Contact with solid obstacles in Urban pauses the simulation. Restart to reset the world.
4. **Capture** pauses and exports the raw camera PNG, sensor packet and a preliminary single-class STOP label from red pixels. Check labels before training. The yellow evaluator boxes are excluded from all three outputs.
5. Keep **Quiet** checked for a laptop. Control samples every 0.1 simulated seconds. The left LiDAR view refreshes on every scan. The camera inspector runs independently with one request at a time. Quiet limits auxiliary updates to about 5 Hz, or 2.5 Hz while comparing neural masks, caps display pixel density at 1× and thins historical map points. Hidden tabs stop stepping. Clear Quiet to render every step. Choose 0.5× for less work per wall-clock second without changing scan resolution.

## Live controls

The bar above the rover shows the controller action, stable lane command, target offset and nearest obstacle in the driving corridor. A positive offset places the target to the right. **Telemetry** follows the camera exposure, so its values can lag the live bar during inference. Switch to **Map** to see the local scan. **Track** already shows the full map.

Open **Tune** under the camera during a drive. **Restore defaults** resets all five settings without moving the rover.

| Control | Default | Effect |
|---|---|---|
| Auto speed | 62.4 cm/s | Sets the autonomous speed limit from 0 to 75 cm/s. Braking and acceleration still apply. |
| Stop sign hold | 2 s | Sets the next stop duration from 0.5 to 5 simulated seconds. |
| Scan history | 3 scans | Keeps 0 to 7 previous ground scans for display. Zero skips the history work. |
| Point size | 1 px | Adjusts the base display size from 1 to 4 pixels. Elevated returns appear larger. |
| LiDAR layers | 48 | Changes the next sensor exposure to 16, 32 or 48 layers and clears history. Step once if paused. |

For a quieter laptop, keep **Quiet** on, select **Tune** to hide the map, and try zero history first. These changes preserve the current sensor resolution. Reducing the layer count also reduces the number of rays hitting small obstacles. Compare the same seed at 48 and 16 layers before drawing conclusions about detection. The sliders are session controls. Layer count also syncs with map settings and is included the next time you apply a map.

With noise disabled, the simulator reuses a scan while the rover and all actors stay still. The camera, elapsed time and controller continue to run. The native packet buffer is reused across frames. Run `node test.js --verify` to check changing layers, noise, moving actors, packet size, speed, history and stop duration.

## Camera lab

![Same camera frame with OpenCV and C++ on the left and the Webots segmentation model on the right](docs/compare.png)

*Left, the cyan and orange fits bound the lane. The green line aims toward the yellow point. Green boxes mark the crossing and STOP signs. Right, the model paints some background areas dark blue and spreads cyan across the crossing. These errors are visible even when the class score looks high. The signs on the left come from OpenCV rules.*

| View | What to look for |
| --- | --- |
| Raw RGB | Untouched 640 × 360 camera exposure |
| OpenCV | White threshold mask, cyan and orange lane fits, green target line, yellow look-ahead point, green sign boxes and orange LiDAR cluster range |
| YOLO masks | Cyan line, dark blue road, orange obstacle and actual class scores |
| Compare | Both methods on one frame. Use Escape to restore the dashboard. |

The observer-only **Labels** switch adds yellow geometric bounds. They are clipped to the camera image but can include objects behind other objects. A box can appear without a detection. The Webots network has no sign classes. The four sign names come from colour, contours and icon tests. Their green boxes are diagnostic. Only the driving detector's STOP result and measured obstacle ranges affect speed.

`POST /inspect` takes exactly 640 × 360 × 4 RGBA bytes. It returns a threshold PNG, sign boxes and elapsed milliseconds. Header `X-Compare: 1` also requests YOLO segmentation and scored boxes. PNGs are data URLs. Each box gives class, left, top, width and height in original pixels, plus a confidence only for the neural model. The same-origin server expects the documented loopback address. If the optional model cannot load, the inspector reports it and retains the classical view. `POST /observe` remains the C++ driving interface.

## Maps and seeds

![Urban loop with a junction on the lower straight and a scan near the rover](docs/urban.png)

*Course overview from an earlier render. The lower straight contains an intersection and crossing. The two tight bends in the middle change the required steering direction. Only the observer sees the whole route.*

![Local scan with gaps behind buildings and a crossing ahead](docs/scan.png)

*Local map detail from the earlier renderer. The rover faces right. The white stripes ahead mark a crossing. Blue rings end at surfaces that block the beams. Thin cyan lines show viewing direction. The current rover appears in the first figure.*


The default is muted daylight with an urban two-lane loop. **New map** selects a different layout family. Settings lets you enter a seed, preview the outline and select Day, Dusk or Night. Urban adds streets, parking pockets, crossings, roadworks, signs, a tunnel and scripted traffic. Cross traffic occupies short side streets. Route choices at intersections and overtaking are outside this exercise.

- [Urban 42](./index.html#seed=42&urban=1&traffic=1&light=1), [Urban 713](./index.html#seed=713&urban=1&traffic=1&light=1) and [Urban 921](./index.html#seed=921&urban=1&traffic=1&light=1) are examples. Seed 0 always selects the adjustable practice oval.
- Links containing a seed without `urban` retain the older course family and dusk default. Try [Foundry](./index.html#seed=42&light=0), [Switchback](./index.html#seed=2026&light=2) or [Woodland](./index.html#seed=17&light=1).
- Save the full URL after applying settings. Restart resets the noise stream and actor timing. Different settings change the scenario. Keep all frames of each layout in the same data split.
- The display uses the current scan and up to seven previous ground scans aligned at their capture poses. Historical scans never enter perception. The 3D LiDAR view draws plain ground in blue. The map fan shows direction.

## Follow one observation

Read lab.js in this order.

- **track, buildTrack, view** construct the selected course and project geometry onto a 640 × 360 camera. For focal length 340 pixels, an object 2 course units right of centre and 10 units forward projects to pixel 320 + 340 × 2 / 10 = 388.
- **scan** intersects rays with the ground, finite guardrail segments, overlapping tree ellipsoids and simple boxes for trunks, signs and parked vehicles. The nearest hit wins. Painted ground has high simulated intensity. Foliage returns can fall slightly inside the canopy. See PLAN.md for a beam calculation. The main view includes observer geometry. It never feeds the detector.
- **tick** captures raw pixels before any overlay. A saved .bin has three little-endian float32 values for speed, longitudinal acceleration and yaw rate, then 640 × 360 × 4 RGBA bytes, then five float32 values per return in order of right, forward, height above ground, intensity and azimuth in radians. The first three fields are idealized measurements, reserved for later fusion. The C++ estimator only reads pixels and returns.
- **lane.js** and **lane.hpp** project an 80 × 48 ground grid onto the image, filter crossing stripes, fit both boundaries, and use pure pursuit toward a point 6.5 course units (97.5 cm) ahead. The browser sends the previous estimate in X-Lane-Centre for the C++ detector. Offline single-frame replay starts with zero prior.
- **advance** limits speed for a red sign plus bright ground returns or an elevated obstacle. By default it holds for two seconds and suppresses repeat stops briefly. Steering changes heading using speed × tan(steering) / wheelbase. This simple controller assumes a flat, marked road and is for simulation only.

### Driving decisions

Each step advances simulated time by 0.1 s. The command label changes after five matching observations. Steering uses the continuous offset every step, so the wheels can turn while the label still says STRAIGHT.

| Condition in automatic mode | Response |
|---|---|
| Both lane fits unavailable | Request zero speed. Clear the lane prior after 15 missed frames. |
| STOP evidence and reflective paint ahead | Limit approach speed. At 3.1 units or closer and speed at most 0.4 units/s, enter the timed hold. Ignore that cue for seven seconds after release. |
| Elevated cluster inside 12 units | Reduce speed. Below 4.25 units (63.75 cm), latch a stop until four consecutive clear samples. |
| Body contact on an urban course | Pause the simulation. Restart to return to the start pose. |

Distances are relative to the sensor origin. The obstacle threshold is a trigger distance, not a measured bumper clearance. The controller assumes a flat road, a fixed lane width and a short straight corridor for obstacle checks. It can miss objects on bends. A red object near unrelated paint can also produce a false stop.

### Packet replay

| Byte offset | Layout | Meaning |
|---|---|---|
| 0 | 3 float32 values | Wheel speed, acceleration and yaw rate |
| 12 | 921,600 bytes | 640 × 360 pixels in RGBA order |
| 921,612 | 20 bytes per return | Five float32 values per point |

A file with N points has 921,612 + 20N bytes. The browser sends the previous lane centre separately in the HTTP header, so a saved packet alone cannot reconstruct every temporal decision.

Replay one or more sensor files through C++ without opening the simulator.

```sh
python3 server.py /path/to/frame.bin
```

Output fields are steering in radians, obstacle and stop distances in course units (100 indicates absent), total inlier count, then box x, y, width, height and confidence for optional inference. The remaining fields are target offset, left and right positions, slopes, inlier counts and rejected row count.

## Optional single-class STOP model for C++

With OpenCV 4 development files including DNN installed, rebuild and restart the server.

```sh
g++ -std=c++20 -O3 -fPIC -shared -DWITH_OPENCV brain.cpp -o brain.so $(pkg-config --cflags --libs opencv4)
STOP_ONNX=/absolute/path/to/stop.onnx python3 server.py
```

Omit STOP_ONNX to use the red pixel baseline. The optional model must be a single-class STOP YOLOv8 ONNX detector with RGB 640 × 640 input and raw float output [1,5,N] in centre x, centre y, width, height, probability order. Only the highest scoring box above the threshold is used. General multi-class weights are incompatible. The Webots segmentation weights are incompatible with this separate STOP interface. Run the server directly after the optional build because run.sh rebuilds the baseline. The optional build and inference need validation with those dependencies.

## Measured checks

The rover and verification suites passed on this workspace. The clear route passed the tunnel and held for 20 ticks at the stop. With a permanent obstruction, the final reported sensor range was 4.243 course units (about 63.6 cm).

The camera evaluator processed 40 headless frames from seeds 713 and 921. It matches one prediction per projected label at box IoU ≥ 0.5 and excludes labels smaller than 10 pixels on either side.

| Method | Matched | Extra | Missed | Precision | Recall |
|---|---:|---:|---:|---:|---:|
| OpenCV sign rules | 73 | 2 | 3 | 97.3% | 96.1% |
| YOLO obstacle boxes | 0 | 0 | 142 | Undefined | 0% |

No obstacle boxes reached the evaluator, so obstacle precision has a zero denominator. The test groups parked cars, traffic, people and gates together. Projected labels may include hidden objects, and these frames are sampled near signs. The numbers describe this test set only. The evaluator does not measure lane-mask accuracy or driving success. The separate LiDAR brake test explains why a successful stop can coexist with poor neural obstacle recall.

The combined camera inspector took 32.8 ms median and 36.0 ms p95 after excluding the first frame. This measures the Python inspection call on this machine, including image encoding. It excludes browser rendering and transport.

## Reproduce the experiments

After building brain.so, run each check separately. Node.js and Python are required. The camera test uses a simplified scanline renderer that omits image sprites, alpha lighting and text. It cannot verify browser frame rate or pixel-perfect visual parity.

```sh
node test.js --rover
node test.js
node test.js 42 17 2026
node test.js --verify
node test.js --urban 42 713
node test.js --evaluate 713 921 | "$HOME/autonomous-car-lab-webots/.lane-env/bin/python" evaluate.py
```

The practice check compares 17 observations against native C++. Generated courses have 100 geometry checks. The Urban checks cover restart, map isolation, a clear drive past the tunnel, the two-second stop, permanent obstruction, full laps and samples replayed through C++. The evaluator matches boxes at IoU ≥ 0.5 on 40 synthetic frames, including partially obscured targets. The interpreter used for evaluation needs the same packages as the inspector.

See the [learning guide](LEARNING.md) for experiments and [Persian technical notes](engine.md) for earlier measurements. [PLAN.md](PLAN.md) records the longer curriculum, including C++ fine-tuning, which is still future work.
