# Источники текстур

| Файл | Что это | Источник и лицензия |
|---|---|---|
| `earth_blue_marble_4096.jpg` | цвет суши, съёмка MODIS | NASA Blue Marble, общественное достояние; из пакета `three-globe` (MIT) |
| `earth_night_4096.jpg` | ночные огни | NASA Black Marble, общественное достояние; из пакета `three-globe` (MIT) |
| `earth_topology_2048.png` | высоты суши | NASA, общественное достояние; из пакета `three-globe` (MIT) |
| `earth_solarsystemscope_3840.jpg` | резкая граница суши и воды | [Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0; через Wikimedia Commons |
| `earth_clouds_solarsystemscope_3840.jpg` | облака | Solar System Scope, CC BY 4.0; через Wikimedia Commons |
| `mercury_…`, `venus_clouds_…`, `venus_ground_…`, `mars_…`, `jupiter_…`, `saturn_…`, `saturn_ring_…`, `neptune_solarsystemscope_*` | планеты и кольца | Solar System Scope, CC BY 4.0; через Wikimedia Commons |
| `milky_way_eso_3840.jpg` | панорама Млечного Пути | [ESO](https://www.eso.org/public/images/eso0932a/)/S. Brunier, CC BY 4.0; через Wikimedia Commons |
| `public/models/human.bin` | фигура человека: сетка, морфы, суставы | [MakeHuman](https://github.com/makehumancommunity/makehuman), CC0 1.0 (общественное достояние), commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482` |
| `earth_normal_2048.jpg`, `earth_specular_2048.jpg`, `moon_1024.jpg` | рельеф, вода, Луна | дистрибутив `three.js` (MIT) |

Карты Solar System Scope изменены: уменьшены, часть сведена к одному каналу, все пережаты.
Из панорамы Млечного Пути убраны звёзды и планета, она уменьшена и пережата.
CC BY 4.0 требует указывать автора: строка о Solar System Scope и ESO есть в итоге пути.

Карта Солнца (`public/textures/planets/sun.webp`) — своя: её считает `scripts/build-sun.mjs`.
