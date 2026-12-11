# End-to-end checks

These check the two ways of bringing your own prices, uploading a CSV or Excel file and giving a link, against a running server. They are not part of `scripts/test.sh`: they need a server with the AlgoQuant license, a network connection and Chrome.

```sh
e2e/run.sh                         # a local server on port 3000
e2e/run.sh https://portoptim.nmfin.tech   # production
```

Production accepts traffic only through portoptim.nmfin.tech; its run.app address returns 404.

`price_data_api.py` sends files and links to the API as the page does, runs the optimizer on what was read and fetches the saved run back. `price_data_ui.mjs` does the same in Chrome: it chooses and drops files, loads links, ticks columns, presses Run and reopens the report from its link. Both also check that unusable files and links are refused with a message.

The link cases in `links.json` use public files that belong to other people. If one fails, open its link in a browser first; the file may have been moved or removed. Every successful case saves a run in the server's report storage.

npm cannot install from a directory whose path contains a colon; copy `e2e` elsewhere if yours does.
