# Catan AI

Open `Catan AI.html` in a browser. The app runs locally with no server or installation. It remembers the last workspace, the light or dark theme you chose, and the saved Live Advisor game in that browser.

## Live Advisor

1. **Set up the board.** In **Board Setup**, choose two to six seats on the standard board, then load a sample or blank layout or randomize it. The tile brush applies one terrain or number to every tile you click. To edit a single piece, tile, or port, click it on the board or use **Edit by ID**.
2. **Choose how much to track.** **Quick Tracking** puts the dice, current turn, your hand, and two recommendations near the board. **Complicated Tracking** shares the same game and adds the full hand editor, development cards, and activity log. Set **Your seat** for advice and **Active player** for roll attribution.
3. **Log the game.** Click a dice total and use **Next turn** as play moves around the table. Choose a seat below the board to place roads and settlements or upgrade a settlement. Confirm before removing a road or city or reassigning a road. **Sync my hand** sets all five resource counts at once. Use **Record trade** for bank, port, and player trades.
4. **Review advice.** Check the top action and fallback, then review the change before recording it. On a seven, use the discard, robber, and steal controls. **Buy my dev card** asks what you drew. Victory Point cards count immediately, and action cards become playable next turn.

Opponent hands are estimates. Advice can use them if you turn that option on. Correct counts after untracked trades, steals, discards, or bank shortages. The scoreboard tracks visible points, Longest Road, and Largest Army. **Undo** reverses the latest update. **Reset game** clears the tracker and starts on a randomized board.

## AI Lab

Pick a candidate and opponent, then **Run benchmark** to compare them on matching boards and dice sequences. **Search weights** tests candidates on training seeds and evaluates the winner on separate seeds. Use replay to inspect a game and **Export JSON** to save the experiment.

**Classic weights** are the default. **Research opening** uses the supplied Hearthsea aggregate findings. **Trained opening** uses a [public 50-game dataset](https://www.kaggle.com/datasets/lumins/settlers-of-catan-games), with 40 games for fitting and 10 held out. Its results are exploratory. The [43,947-game archive](https://github.com/OrgadYron/catan_43k_games_dataset) was unavailable and was not used. To reproduce the fit with the [CSV mirror](https://github.com/DevinRS/Settlers_of_Catan_Analysis/blob/main/Analysis1/catanstats.csv), run `node train-opening.mjs catanstats.csv trained-opening.js`.
