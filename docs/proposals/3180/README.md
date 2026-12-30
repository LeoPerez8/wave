# Concert tickets in Wave Canvas

On this design branch the web Home route renders the real ShowShelf with three sample dates.
Run `pnpm --filter @wave/mobile canvas:snapshot` and `pnpm --filter @wave/mobile canvas --port 8186`.
Open http://localhost:8186/?db=empty&device=s24plus&lang=pt-BR&theme=dark.
The web fixture replaces the old standalone HTML study. Remove the fixture before shipping.

The [Tear Ticket](https://reactbits.dev/micro/tear-ticket) reference supplies the horizontal proportions, inset portrait, footer, perforations and right stub. The barcode is decoration. The digits use the event date. The native gesture follows [Stack](https://reactbits.dev/components/stack) without tearing or rotating. Swipe either way across the photo or stub to cycle through the dates.
