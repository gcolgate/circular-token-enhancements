# Circular Token Enhancements

A Foundry VTT module for circular token highlights, external resource bars, and foreground token information. It draws black-backed circular hover and selection outlines, moves native Bar 1 and Bar 2 outside the token, can hide Hover Distance's rectangular highlight, and can keep nameplates, resource bars, and distance tooltips above overlapping token artwork.

This module is separate from the Iris D&D 5e modules. It was built for Daggerheart on Foundry 14.

## Requirements

- Foundry Virtual Tabletop **14**
- [Daggerheart](https://foundryvtt.com/packages/daggerheart) 2.13.2 or later (verified on 2.13.2)
- Optional: [Hover Distance](https://foundryvtt.com/packages/hover-distance) 6.0.2

Disable **Border Control** and **Attribute Bar Colors for Tokens** if they are installed. Those modules also restyle token borders and bars.

## Install

**From a Manifest URL** (Foundry Setup or The Forge):

```
https://github.com/gcolgate/circular-token-enhancements/releases/latest/download/module.json
```

**From this repo** (local development): copy or clone the `circular-token-enhancements` folder into `{userData}/Data/modules/circular-token-enhancements`.

If you are upgrading from 1.0.0, replace the existing folder. The module ID is unchanged, so saved world settings are retained.

## What's new in 1.1.1

- Token nameplates draw in front of resource bars on the foreground layer, matching native Foundry order.

See the [1.1.1 release notes](https://github.com/gcolgate/circular-token-enhancements/releases/tag/1.1.1).

## What's new in 1.1.0

- Nameplates, resource bars, and optional Hover Distance tooltips can render on a shared foreground layer above all token artwork.
- Hovered-token information takes priority over selected and other tokens if overlays overlap.
- Three new world settings turn each foreground overlay on or off independently.

See the [1.1.0 release notes](https://github.com/gcolgate/circular-token-enhancements/releases/tag/1.1.0).

## What's new in 1.0.0

- Circular hover and selection highlights with a black outer stroke and a thinner colored stroke.
- Native Bar 1 above the token and Bar 2 below, centered on the token. Segments, colors, values, and Foundry visibility are unchanged.
- Optional suppression of Hover Distance's rectangular `HDHighlight` graphic. Distance and range text stay visible.
- World settings for each feature, including radius, outline widths, color overrides, bar spacing, and bar swap.

See the [1.0.0 release notes](https://github.com/gcolgate/circular-token-enhancements/releases/tag/1.0.0).

## How it works

Enable it in Foundry: **Manage Modules** → **Circular Token Enhancements**.

Configure options in **Configure Settings → Module Settings → Circular Token Enhancements**. Settings are world-wide.

Selection uses Foundry's controlled color. Hover uses disposition color unless a valid custom hex color is set. Selection takes precedence over hover.

The foreground layer keeps native nameplates, bars, and tooltips in their original local positions. Nameplates draw in front of the resource bars. It respects Foundry visibility and hidden-token rules. The module does not write token documents, actor data, or prototype overrides. Disabling it or reloading the browser restores the original visuals.

## Defaults

| Setting | Default |
| --- | --- |
| Circular highlights / hover / selection | On |
| Radius fraction | 0.50 |
| Black outline | 8 canvas pixels |
| Colored outline | 3 canvas pixels |
| Color overrides | Blank (use Foundry colors) |
| Move resource bars | On |
| Bar spacing | 10 canvas pixels |
| Swap bars | Off |
| Hide Hover Distance background | On |
| Render nameplates above all tokens | On |
| Render resource bars above all tokens | On |
| Render distance tooltips above all tokens | On |

All features can be configured independently. The master circular highlight option governs the native-border replacement. Bar 1 and Bar 2 are positional labels, not hardcoded Hit Point or Stress fields. Customize the assigned resources in native token configuration.

## Compatibility and limitations

The circle is based on token dimensions, not a per-image alpha contour. Large or noncircular artwork, unusual scales, or rectangular tokens may need a different radius. Foreground information stays above token artwork, but nameplates, bars, and tooltips can still overlap each other in crowded scenes. Adjust bar spacing or turn off individual foreground settings if needed.

Dynamic Token Rings were not the diagnosed case. Test separately if those rings are enabled. This module leaves the native mesh and ring shader alone.

If another visual module conflicts, disable that module temporarily or switch off the affected feature.

## License

MIT. See [LICENSE](LICENSE).
