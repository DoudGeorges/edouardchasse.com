# Portfolio analytics

Keep agent visits and synthetic events out of the production Umami database on `doudpi`. Test collection with a local mock. For live checks, use read-only HTTP requests or set `umami.disabled` to `1` on the portfolio origin and block both collector URLs in the browser context before opening the site.

The public collectors are `https://edouardchasse.com/stats/api/send` and `https://stats.edouardchasse.com/api/send`.
