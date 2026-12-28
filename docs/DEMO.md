# Recording plan

## Before recording

1. Start Docker Desktop.
2. In the project folder, start with an empty stream. The first command deletes the old demo alerts.

   ```bash
   docker compose down -v
   ```

   ```bash
   docker compose up --build
   ```

3. Wait for the line `[WORKER] worker-1 waiting for messages`, then open http://localhost:5173.
4. Set the screen to 1920 x 1080. Set the browser zoom to 100% and press F11 for full screen. The whole page should fit without scrolling.
5. Pick light or dark with the **Light / Dark** button.
6. Check these on the page: both browsers say **Connected**, both workers say **Alive**, the bridge says **ON**, and "Servers listening" is **2**.
7. Do one full practice run. Then reload the page. If a worker says **Killed**, click its **Start** button.
8. Turn off notifications on your computer.

Optional: record a few seconds of the terminal too. The log lines tell the same story.

## The recording

The speech takes about 1.5 minutes. Click at the start of each row, then speak. The times are a plan, not a rule.

| Time | Click or show | Line of the speech |
|---|---|---|
| 0:00 to 0:10 | Show the full dashboard. Do not click. | "Imagine an alert says your payment failed..." |
| 0:10 to 0:33 | Point the mouse at the orange Pub/Sub column, then at the blue Streams column. | "It depends on how the server sent it..." until "...you read what you missed." |
| 0:33 to 0:43 | Click **Send alert from server-a**. Point at the pop-up in Browser B. | "My project sends every alert both ways..." until "...it pops up on browser B too." |
| 0:43 to 0:50 | Click **Pub/Sub bridge: ON** so it says OFF. Click **Send alert from server-a**. Point at the empty pop-up area in Browser B. | "If I turn off the Pub/Sub bridge, browser B gets no pop-up." |
| 0:50 to 1:02 | Click the bridge again so it says **ON**. Click **Demo 1**. It takes about 9 seconds. At the end, point at **0 / 5** and **5 / 5** in Browser B. | "Now browser B goes offline..." until "...The stream delivers all five." |
| 1:02 to 1:16 | Click **Demo 2**. It takes about 11 seconds. Point at the killed worker and its pending number, then at the other worker. | "Next, I kill a worker..." until "...claims it and finishes it." |
| 1:16 to 1:26 | Point at the Activity stream: the number stored, and the limit. | "With more servers..." until "...I trim the old entries." |
| 1:26 to 1:35 | Show the full dashboard again. | "What I learned is simple..." |

The demo times come from a real run. The caption next to the demo buttons always says what is happening, so if you speak faster than the demo, wait for the caption.

## If something goes wrong

| Problem | What to do |
|---|---|
| The page says "Waiting for the app servers and Redis..." | Wait 10 seconds. Then run `docker compose ps`. Every service should say "healthy". |
| "port is already allocated" when starting | Another program uses the port. Copy `.env.example` to `.env`, change that port, and start again. |
| Browser B still gets a pop-up with the bridge off | Check that the button says **OFF** before you send. |
| Browser B gets no pop-up in the first step | The bridge is off. Click it so it says **ON**. |
| Demo 1 does not end at 0 / 5 and 5 / 5 | You clicked something while it was running, or the page is open in a second tab. Close the other tab, reload, and try again. |
| A worker says **Killed** before Demo 2 | That is fine. Demo 2 starts all workers first. |
| You want a clean table | Stop with `Ctrl+C`, then do step 2 again. |
| Everything is stuck | `docker compose restart`, then reload the page. |
