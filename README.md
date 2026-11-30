# [edouardchasse.com](https://edouardchasse.com)

My personal website and engineering portfolio.

## Tech Stack

Astro builds the pages, and Cloudflare Workers serves them as static HTML. The PCB scene uses Three.js and TypeScript.

## How It Works

- The home page features two projects from the full index. Each project has a Markdown write-up covering the approach and outcome, with links to the source.
- The board model comes from the KiCad design for the mjbots moteus-c1 motor controller. As you scroll on desktop, the camera moves from an angled view to nearly overhead. Phones and browsers with reduced motion enabled show a still of the same board.

## Analytics

Add standard UTM parameters to selected links, for example `/?utm_source=github&utm_medium=referral&utm_campaign=portfolio&utm_content=bio`. In Umami's **UTM** insight, compare **Source** and **Content**. Untagged visits use the referrer supplied by the browser. The **Attribution** insight can use an event such as `contact-email` as a conversion.

**Events** includes project opens from the featured list or index, project source and evidence clicks, section jumps, and views of the Featured Projects, Contact, and project Outcome headings. Heading views fire once per page when at least half the heading is visible. `project-engaged` measures 15 seconds in a visible project tab. `contact-email-copy` counts copies of selected text inside the displayed email link. `pcb-scene-live` records the first live render and `pcb-scene-fallback` includes the renderer's fallback reason. **Performance** shows real-user Web Vitals.

Open `/shh` to set `umami.disabled` to `1` in this site's local storage. Repeat in each browser profile, after clearing site data, and in each new private browsing session. The portfolio skips the tracker for opted-out browsers and browsers that report `navigator.webdriver`. Playwright also starts with the opt-out set for the production site. Local and preview Workers discard collection requests.
