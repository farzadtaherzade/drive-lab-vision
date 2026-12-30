# Learn autonomous driving with Drive Lab

[Home](README.md) · [Project reference](PROJECT.md) · [فارسی](LEARNING.fa.md)

Start with the vehicle running. You can finish the first lesson without reading any code. By the end you should be able to take a saved frame, explain the steering angle, identify which sensor caused braking and design a fair test of a detector.

## 1. Why did the rover stop? · 10 minutes

Run `./run.sh` from the project directory and open [Drive Lab](http://127.0.0.1:8765). Keep **Quiet** enabled. Use **Tune → Restore defaults**. In **Settings**, select Urban course, seed 42, Day, noise 0. Disable moving obstacles. Leave automatic driving on.

**Predict first.** If the rover stops in front of a parked car, will it start moving after two seconds?

Run these three trials with **Apply & restart**. Watch **Controller**, **Path ahead** and **Speed**. Pause with Space or the round button. Step with the button immediately to its right. Each step advances the simulation by 0.1 seconds, even at 0.5× playback.

| Trial | Stop sign | Parked car in lane | Record |
|---|---|---|---|
| A | Off | Off | Does it pass the first crossing? |
| B | On | Off | Count the ticks showing Holding. Does it resume? |
| C | Off | On | Record the range when speed settles to zero. Wait three simulated seconds. |

**Check your explanation.** A clear run rules out a controller that always stops. In B, a red cue and reflective paint trigger a timed hold. Two seconds equals 20 steps. In C, elevated LiDAR returns keep the path blocked. Waiting alone cannot clear it. A zero speed and a frozen clock mean different things. If the clock advances, the simulation is running.

Repeat B with **Stop sign hold** set to 0.5 s before reaching the sign. Expect five ticks. Restore defaults before continuing.

## 2. How does a pixel become a ground measurement? · 15 minutes

Select **Raw RGB**, pause on a straight, then switch to **OpenCV**. Find the same lane marking in both views. The camera looks horizontally from 1.45 course units above flat ground. One unit represents 15 cm on this rover.

For a ground point X units to the right and F units forward, image coordinates are measured from the top left.

```text
u = 320 + 340 × X / F
v = 180 + 340 × 1.45 / F
```

The centre pixel is (320, 180). The focal length is 340 pixels. At X = 2 and F = 10 the point lands near (388, 229). Doubling F gives (354, 205). The same lateral distance occupies fewer pixels farther away.

**Try it.** A paint pixel is at (354, 229). Recover its approximate ground position before reading on.

**Check.** F = 493 / (229 − 180) ≈ 10.06 units. X = (354 − 320) × F / 340 ≈ 1.01 units. A one-pixel error matters more near the horizon because the denominator approaches zero. This equation assumes a point on the ground. Using the top of a sign would give a misleading distance.

**Read** the lookup table inside `lane::detect` in [lane.hpp](lane.hpp). It precomputes where to sample an 80 × 48 ground grid. The forward rows span 3.2 to 7.9 units, so the example at 10 units is outside the actual fit.

## 3. How do we keep a crossing out of the lane fit? · 20 minutes

Open **Telemetry** and approach a crosswalk one step at a time. Compare the left and right inlier counts with the rejected row count. The Persian label **ردیف معتبر چپ و راست** gives the accepted observations on each side.

![Lane fits beside the neural mask](docs/compare.png)

On the left, follow the cyan and orange boundaries up to the crossing. The green line is the target and the yellow dot marks the look-ahead distance. Imagine fitting a line to every white pixel. A crossing would supply many points across the road.

Follow one row through [lane.hpp](lane.hpp).

1. Threshold weighted brightness above 160. Consecutive white cells form a run.
2. Reject a row with more than 36 white cells or more than three runs. A row with four narrow runs fails even if only eight cells are white.
3. Pick the nearest run on each side of the previous centre estimate. Fit each boundary independently as `x = a + b × (F − 6.5)`. Here a is the boundary position at the target, and b describes its slope.
4. Discard samples whose lateral error exceeds 0.3 units, then fit again. Each fit needs at least five samples spanning 0.79 units or more.
5. Check the estimated width against 3.92 units. If only one edge survives, shift it inward by half a lane.

**Try it.** If only the right edge survives at +2.26, where is the centre? If the left edge also appears at −1.66, does the answer change?

**Check.** Both estimates are +0.30 units, or 4.5 cm right. The first uses 2.26 − 1.96 and the second uses the mean. The one-edge estimate depends on knowing the lane width. A curve, shadow or unusual road width can break that assumption.

## 4. From an offset to steering · 15 minutes

The controller aims at a point 6.5 units ahead. The front wheels steer by an angle δ. The wheelbase L is 1.4 units. A shorter look-ahead reacts more sharply to the same offset.

```text
α = atan2(offset, 6.5)
curvature = 2 × sin(α) / 6.5
δ = atan(L × curvature)
```

For +0.30 units, α is about +2.64° and δ about +1.14°. A positive steering angle turns the rover right. The lane label uses the opposite sign convention for deviation and has a ±6° dead band. **STRAIGHT** can appear while the wheels are correcting a small error.

**Run this C++ experiment** from the project root. It uses the actual estimator with a synthetic straight lane shifted by 0.30 units. The program creates a temporary executable and leaves the project sources unchanged.

```sh
demo=$(mktemp)
g++ -std=c++20 -O2 -x c++ -o "$demo" - <<'CPP'
#include "brain.cpp"
#include <iostream>
int main() {
    static unsigned char pixels[360][640][4]{};
    for (int v = 181; v < 360; ++v) {
        double f = 493.0 / (v - 180);
        for (int u = 0; u < 640; ++u) {
            double x = (u - 320) * f / 340;
            if (std::abs(std::abs(x - 0.30) - 1.96) < 0.09)
                for (int c = 0; c < 3; ++c) pixels[v][u][c] = 255;
        }
    }
    Estimate e{};
    lane::detect(&pixels[0][0][0], 0, e);
    std::cout << e.offset * 15 << " cm, " << e.steering * 180 / std::acos(-1)
              << " degrees, " << e.rows << " inliers\n";
}
CPP
"$demo"
rm -f "$demo"
```

Our run printed `4.4254 cm, 1.11896 degrees, 96 inliers`. Change `x - 0.30` to `x + 0.30` and rerun. The signs of the offset and steering should reverse. Sampling and rounding can change the last digits. Trace the transition from `out.steering` in [lane.hpp](lane.hpp) to `advance()` in [lab.js](lab.js). The five-frame filter stabilizes the text label. Steering is continuous.

## 5. Which LiDAR points matter? · 15 minutes

![Ground rings, white paint and raised returns](docs/rover.png)

Switch to **3D LiDAR**. Set **Scan history** to zero. With the car paused, change **Point size**. The dots grow without producing a new measurement. Now change **LiDAR layers** and step once. There are 720 horizontal directions. With 16 layers the sensor casts 11,520 rays, with 48 it casts 34,560. A ray can miss, so the displayed return count can be smaller.

In [brain.cpp](brain.cpp), look for `hits`. The driver filters for points ahead, within one unit of the centre laterally and strictly between 0.3 and 1.8 units high. It groups them by `floor(2 × forward)`. Three points in the same half-unit interval make a candidate obstacle.

**Predict.** All four returns below have lateral position zero. Which ones trigger braking?

| Forward | Height | Role |
|---:|---:|---|
| 4.08 | 0.00 | Ground |
| 4.12 | 0.60 | First raised hit |
| 4.31 | 0.80 | Second raised hit |
| 4.49 | 0.90 | Third raised hit |

**Check.** The last three all land in bin 8. The closest accepted range is 4.12 units, or 61.8 cm. This is below the 4.25-unit blocking threshold. Moving the last hit to 4.51 splits the cluster. With these four points alone, no bin qualifies. Explain why a thin object or fewer layers could make this happen.

## 6. What does YOLO contribute? · 20 minutes

Use **Compare** on a paused frame with the local server and compatible model installed. If the model is missing, use the figure in lesson 3. The left view uses brightness, shape and colour tests. The right view predicts masks for line, road and obstacle. Look for dark blue on the background and cyan across the crossing. A confident prediction can still cover the wrong pixels.

Read `segment()` in [perception.py](perception.py) in four passes.

1. Resize to 320 × 180 and add six rows on each vertical edge to obtain 320 × 192. Reverse that padding when drawing a box.
2. For each of 1,260 candidates, read four box values, three class scores and 32 mask coefficients. These add up to 39.
3. Select the strongest class and filter at 0.25. Non-maximum suppression removes overlapping duplicates within each class using a 0.5 overlap threshold.
4. Combine 32 prototype masks with the candidate coefficients, resize, remove padding and crop to the box. Positive values select foreground pixels.

**Check.** Why can a STOP box appear on the left when the model has no STOP class? OpenCV finds the sign using contour rules. The default C++ controller separately checks red camera samples and bright LiDAR returns. The segmentation preview has no control authority. The optional single-class C++ STOP model is another network.

## 7. Measure the errors · 20 minutes

Pause and select **Capture → Sensor file**. Save the file, then run `python3 server.py /path/to/frame.bin` with its actual path after building the library. Compare the first four values with steering, obstacle range, stop range and inlier count. Multiply a real range by 15 for centimetres. The value 100 means no detection. Steering is in radians. A replay starts with zero lane prior.

For a repeatable comparison, follow [the evaluation commands](PROJECT.md#reproduce-the-experiments). The evaluator counts a match when the intersection area divided by the union area of two boxes is at least 0.5. Each label can match only once.

- Precision asks how many reported detections matched. For the sign test, 73 / (73 + 2) = 97.3%.
- Recall asks how many labelled objects were found. Here 73 / (73 + 3) = 96.1%.
- For the obstacle test there were zero predictions. Recall was zero and precision was undefined. Inspect label visibility before blaming one component.

**Before training.** Capture a STOP frame, export the PNG and YOLO label, and check the red region by eye. A label contains class ID, normalized centre x and y, width and height. For a 64 × 36 box centred at (320, 180), the row is `0 0.5 0.5 0.1 0.1`. A poor label teaches a poor target. Keep entire layouts together when splitting training and evaluation. This project currently runs inference and exports examples. The C++ training loop and loss plots remain future work.

## Final experiment

Use the same urban seed, lighting and obstacle settings for two runs. Change only the layer count. Record the first detected range, final stopped range, whether contact occurred and whether the rover resumed after the path cleared. Repeat on a second seed. Save the full settings URL and record any live changes separately.

| Seed | Layers | First range (cm) | Stopped range (cm) | Contact | Resumed | Explanation |
|---|---:|---:|---:|---|---|---|
| 42 | 48 | | | | | |
| 42 | 16 | | | | | |
| 713 | 48 | | | | | |
| 713 | 16 | | | | | |

Finish by explaining one failed or surprising prediction using a specific camera pixel, LiDAR bin or line of code. Keep the observation separate from your explanation. That makes the next test easier to design.
