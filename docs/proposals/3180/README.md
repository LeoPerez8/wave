# Home ticket stack study

Copy the files in this directory to an empty scratch directory outside the workspace.
Run these commands in PowerShell there, then open Wave.html. The artist and dates are sample content.
The HTML embeds the React Bits license. Keep the generated file local.

```powershell
npm init -y
npm install react@19.3.1 react-dom@19.3.1 motion@15.0.3 esbuild@0.28.2
$root = "https://raw.githubusercontent.com/DavidHDev/react-bits/9dccc7e0f435e05c78c1464bce375cd37281b7d1"
foreach ($file in "Stack.tsx","Stack.css") {
  Invoke-WebRequest "$root/src/ts-default/Components/Stack/$file" -OutFile $file
}
Invoke-WebRequest "$root/LICENSE" -OutFile LICENSE
Invoke-WebRequest "https://cdn-images.dzcdn.net/images/artist/a2ca70ff88cb2ddb90b6860ba038f16f/250x250-000000-80-0-0.jpg" -OutFile artist.jpg
node build.cjs
```

Optional local Inter fonts use the naming pattern ticket300Light.woff through ticket600SemiBold.woff.
Check that holding either column leaves the card still, swiping in either direction cycles through all three dates and tapping opens the ticket provider.
