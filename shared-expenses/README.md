# Shared expenses

A password-protected page for splitting costs in a group. The only dependency is the Anthropic SDK, for reading receipts.

- `index.html`: the page. It holds no data and no password.
- `server.js`: checks the password, stores everything in `DATA_DIR`.

| Variable | Use |
|---|---|
| `PASSWORD` | Required. Shared by everyone. Case and outer spaces are ignored. Changing it signs everyone out. |
| `SECRET` | Required. Long random string that signs the login cookie. |
| `DATA_DIR` | Where `data.json` and `photos/` live. A Railway volume at `/data` in production. |
| `ANTHROPIC_API_KEY` | Optional. Turns on filling in expenses from receipt photos, up to 100 reads a day. |

Run `PASSWORD=x SECRET=y DATA_DIR=/tmp/se npm start`, test with `npm test`.
On Railway the service's root directory is `/shared-expenses`. Run one replica only: the data is a file.
