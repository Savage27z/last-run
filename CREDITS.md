# Credits and licences

Everything that ships in the game, with its source and licence. Licence texts that must travel with the game are in `public/licences`.

## Characters and animation: Microsoft Rocketbox

[microsoft/Microsoft-Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), Copyright (c) 2020 Microsoft, **MIT**. Converted from FBX to GLB, with 35 of the facial blendshapes kept.

| In the game | Rocketbox asset | Changes |
| --- | --- | --- |
| The Gambler | `Male_Adult_03` | None |
| The Widow | `Business_Female_03` | Suit dyed black |
| The Kid | `Male_Adult_20` (an adult avatar) | None |
| You | `Business_Male_01` | Head hidden, blendshapes removed |
| Seated idle motion | `m_sit_table_idle_neutral_01`, `m_sit_table_idle_nervous_01`, `f_sit_table_idle_neutral_01` | Resampled to 10 frames per second |

## Textures, props and lighting: Poly Haven

All **CC0** ([licence](https://polyhaven.com/license)). Credit is not required, but deserved.

| Asset | Used for | Author | Licence |
| --- | --- | --- | --- |
| [Green Chair 01](https://polyhaven.com/a/GreenChair_01) | Chairs | Kirill Sannikov | CC0 |
| [Wine Bottles 01](https://polyhaven.com/a/wine_bottles_01) | Bottle on the table | Rico Cilliers, Jurita Burger | CC0 |
| [Vintage Pocket Watch](https://polyhaven.com/a/vintage_pocket_watch) | Watch on the table | Tal Swicegood | CC0 |
| [Brass Candleholders](https://polyhaven.com/a/brass_candleholders) | Candlestick | Tina | CC0 |
| [Vintage Suitcase](https://polyhaven.com/a/vintage_suitcase) | Luggage racks | Maximilian Schuster | CC0 |
| [Cigarette Case](https://polyhaven.com/a/cigarette_case) | Case on the table | Michał Wiśniewski | CC0 |
| [Rosewood Veneer1](https://polyhaven.com/a/rosewood_veneer1) | Panelling, trim, revolver grip | Jenelle van Heerden | CC0 |
| [Wood Table Worn](https://polyhaven.com/a/wood_table_worn) | Table top | Dimitrios Savva, Rico Cilliers | CC0 |
| [Velour Velvet](https://polyhaven.com/a/velour_velvet) | Curtains | colormass, Rico Cilliers | CC0 |
| [Floral Jacquard](https://polyhaven.com/a/floral_jacquard) | Ceiling cloth | colormass, Rico Cilliers | CC0 |
| [Dirty Carpet](https://polyhaven.com/a/dirty_carpet) | Carpet | Rohit Seervi | CC0 |
| [Dark Wooden Planks](https://polyhaven.com/a/dark_wooden_planks) | Floor | Amal Kumar | CC0 |
| [Warm Restaurant Night](https://polyhaven.com/a/warm_restaurant_night) | Reflections (HDRI) | Greg Zaal, Jarod Guest | CC0 |

## Typefaces

| Typeface | Licence |
| --- | --- |
| Limelight | SIL Open Font Licence 1.1 |
| Jost | SIL Open Font Licence 1.1 |
| Special Elite | Apache Licence 2.0 |

## Code libraries

three.js (MIT) and postprocessing (Zlib) ship in the game. Vite, Vitest, TypeScript and glTF Transform are used to build it.

## Made for this game

The revolver (`tools/build_revolver.py`), the carriage, table, lamp and glasses, the landscape outside, and every sound and note of music (`src/engine/audio.ts`).
