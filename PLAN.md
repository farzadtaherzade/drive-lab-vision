# Autonomous car learning lab

Draft for discussion. Simulation only. The first experiment asks whether a car can find a lane on a road it has never seen.

## First map

Confirmed two-lane loop with curves, a stop line, a crosswalk and a junction. Proposed layout below. Use simple, consistent signs for learning. No country-specific rules are required. Default to right-hand driving.

```text
        long straight → lane calibration
     ╭────────────────────────────────╮
     │                                │
 broad bend                       crosswalk
     │                                │
     ╰──── S bend ──────┬── stop line ─╯
                       │
                   side road
```

Use one shared map format for three workflows. First ship the fixed practice loop. Then add a browser editor to drag road control points, adjust lane width, place signs and crossings, and save or reload a layout. Generate unseen test loops from repeatable seeds using the same format. Check lane continuity and reject accidental road overlaps. Keep test seeds private to the evaluator.

Start on the straight. Introduce one difficulty per lap. First measure lane fit on curves, then add a stop sign at the junction, then a pedestrian at the crossing. Move signs and vary the approach distance on later runs to test whether the detector depends on location.

## First autonomous drive

Run three trials from the straight at a proposed 15 km/h. On a clear loop the car must stay in its lane and complete a lap. At a stop sign it must halt before the line, hold for two simulated seconds and continue when clear. With a stationary obstacle in the lane it must stop without contact and remain stopped until the path clears. Include a clear-road trial to catch a controller that always brakes. Repeat on held-out layouts and report failures separately.

## What the car knows

Run the simulator in a web browser with Three.js, a fixed simulation step and a kinematic bicycle model. Use the same geometry for rendering and LiDAR ray intersections. Keep the dashboard and scoring in the simulator. Use a separate native C++20 process for perception and control. Connect over a local WebSocket.

- Send only timestamped front camera pixels, 360° multi-layer LiDAR returns in sensor coordinates, wheel speed and IMU measurements. Allow sensor calibration and vehicle dimensions. Start at 640 × 360 pixels and 10 sensor updates per simulated second. Benchmark before increasing resolution.
- Return estimated lane curves, object boxes, confidence, obstacle clusters and optional steering, throttle and brake commands. In manual mode, log the proposed commands without applying them.
- Exclude world position, road geometry, random seed, object IDs, labels, true distances and dashboard overlays from the input. Render the sensor image before adding any visualization. Validate the message schema and replay recorded observations with the browser closed.
- The simulator may export labels for offline training and scoring. Split by road layout before collecting frames. Keep test layouts out of training and tuning. Strip filenames and labels from inference inputs.
- Advance in fixed steps while learning so slow inference slows simulated time. Measure wall-clock latency separately. Later test delayed and missing observations.

## Experiments in order

| Step | Build and learn | Check |
| --- | --- | --- |
| 1 | Drive a simple car manually. Inspect raw camera frames and record a run. | Replay the same steering inputs and compare trajectories. Confirm the camera never sees the HUD. |
| 2 | Use C++ OpenCV to isolate markings, transform the road plane to a top view and fit lane curves. | Show each intermediate image. Measure lateral error in metres and the fraction of frames with no estimate on curves and broken markings. |
| 3 | Cast LiDAR rays, convert angles and ranges to points, cluster nearby points and estimate clearance. | Place a wall at measured distances. Plot range error and missed obstacles as noise increases. |
| 4 | Export visible sign boxes with occlusion checks. Fine-tune a small YOLO detector in C++ using LibTorch and compatible weights. | Verify a tiny batch can be learned first. Then report per-class precision, recall and confusion on unseen roads. Time training before committing to a dataset size. |
| 5 | Calibrate camera and LiDAR, align timestamps and project clusters into the image. | Compare camera alone, LiDAR alone and both on the same recordings. Test two objects in one line of sight. |
| 6 | Follow the estimated lane using pure pursuit and regulate speed with a feedback controller. Add stopping states and a safe response to missing detections. | Measure lane departures, stop-line error, collisions and interventions per kilometre. Review every failed run. |

## C++ YOLO lab

Fine-tune a small pretrained detector. Draw one labelled box by hand and convert its corners to normalized centre, width and height. Calculate intersection over union for one prediction. Then trace one training batch through preprocessing, forward pass, target assignment, box and classification losses, gradient calculation and optimizer update. Plot each loss separately. Decode predictions, inspect duplicate boxes and compare confidence thresholds. Save and reload a checkpoint and verify predictions on the same frame.

## Learning workflow

Start from C++ basics with short optional primers on types, vectors, functions, memory ownership and CMake as needed. Readers familiar with C++ can skip directly to the diagrams, math and exercises. For each step document the question, diagram, equations with units, small worked example, C++ implementation, run command, expected result and one failure to reproduce. Predict what changing a parameter will do, run the same recording twice and record what changed.

Dashboard proposal: third-person view, raw and annotated camera toggle, bird’s-eye LiDAR, speed, steering, sensor age, detector confidence and processing time. Include pause, single-step and replay. Keep ground truth behind an evaluator toggle.

## Laptop constraints and open checks

Training runs only on this laptop. Confirm the detector architecture and weight compatibility before implementing the C++ training loop. Local inventory reports an integrated AMD GPU and 15 GiB RAM. Start with a CPU benchmark using 320 × 320 training images, a frozen backbone and batches of one or two. Measure peak memory and seconds per batch. Run offline training with the browser closed. OpenCV was not discoverable through pkg-config.

## Sample lesson — what does one LiDAR return mean?

Use a sensor frame with x forward, y left and z up. A horizontal beam returns a range of 10 m at 30° left. Its point is x = 10 cos(30°) = 8.66 m forward and y = 10 sin(30°) = 5 m left. The range alone cannot tell us whether the obstacle blocks our lane.

Exercise: place a flat wall 8 m ahead, perpendicular to the car. Predict the readings at 0° and ±30° before running the simulator. The centre ray should read 8 m and the angled rays about 9.24 m if the wall is wide enough. After conversion all three points should have x = 8 m. A curved plot suggests an angle or coordinate error. In C++, convert degrees to radians before calling std::sin and std::cos.
