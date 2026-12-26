# 霧月村角色卡面

下表八張卡面由內建 ImageGen 生成，統一輸出為 1024 × 1536 的直式 WebP。牌名已印在卡面底部。

| 角色 | 圖檔 |
| --- | --- |
| 狼人 | [wolf.webp](wolf.webp) |
| 預言家 | [seer.webp](seer.webp) |
| 守衛 | [guard.webp](guard.webp) |
| 村民 | [villager.webp](villager.webp) |
| 女巫 | [witch.webp](witch.webp) |
| 獵人 | [hunter.webp](hunter.webp) |
| 騎士 | [knight.webp](knight.webp) |
| 愚者 | [fool.webp](fool.webp) |

## 待補美術

狀態為「待補」的卡面目前是暫用圖，只有簡單線條圖示，需要換成和其他卡片同風格的正式插畫。

| 角色 | 要覆蓋的圖檔 | 風格參考 | 狀態 |
| --- | --- | --- | --- |
| 黑狼王 | [wolf-king.webp](wolf-king.webp) | [wolf-beauty.webp](wolf-beauty.webp)、[wolf.webp](wolf.webp) | 完成 |
| 禁言長老 | [silencer.webp](silencer.webp) | [wolf-beauty.webp](wolf-beauty.webp)、[seer.webp](seer.webp) | 完成 |
| 白狼王 | [white-wolf-king.webp](white-wolf-king.webp) | [wolf-beauty.webp](wolf-beauty.webp)、[wolf-king.webp](wolf-king.webp) | 完成 |
| 馴熊師 | [bear-tamer.webp](bear-tamer.webp) | [wolf-beauty.webp](wolf-beauty.webp)、[hunter.webp](hunter.webp) | 完成 |
| 雪狼 | [snow-wolf.webp](snow-wolf.webp) | [wolf-beauty.webp](wolf-beauty.webp)、[white-wolf-king.webp](white-wolf-king.webp) | 完成 |
| 隱狼 | [hidden-wolf.webp](hidden-wolf.webp) | [wolf-beauty.webp](wolf-beauty.webp)、[villager.webp](villager.webp) | 完成 |

### 交付規格

- 1024 × 1536 直式 WebP，檔案約 300–600 KB，不透明、滿版。
- 直接覆蓋上表的同名檔案，不需要改程式。伺服器啟動時會讀取這些檔案，所以不能刪除或改名。
- 牌框、松枝、月亮徽章、拱窗、牌名欄的位置和線條比照 `wolf-beauty.webp`。不要沿用暫用卡面的圖示。
- 牌名印在卡面底部，必須是正確的繁體字，除此之外不能有其他文字。
- 縮成手機上的小圖時，仍要一眼認得出角色，也要和風格參考裡的角色明顯不同。
- 完成後重新啟動伺服器，在遊戲的身分牌上確認顯示正常，再把上表的狀態改成「完成」。

### 共用提示

附上 `wolf-beauty.webp` 當版型參考，再接上各角色的描述。

```text
Create one matching portrait 2:3 role card, 1024x1536, flat full-bleed artwork. Use the attached card as the locked layout reference: keep the charcoal paper grain, antique gold double border, corner pine sprigs, crescent medallion, arch and dark bottom title panel, with the same positions and line weights. Replace only the illustration inside the arch and the title. Mature matte gouache and finely engraved ink with visible printed grain, moonlit folk-horror mountain village, one large clear subject, restrained near-black shadows and silver highlights. No other text, logo, watermark, gore, mockup or outer margin.
```

### 黑狼王

遊戲中的能力：和狼隊一起襲擊，出局時可以再帶走一人。

```text
Illustration: A towering black-furred werewolf king wearing a jagged, tarnished iron crown and a torn dark crimson royal mantle, three-quarter bust, one clawed hand raised as if to drag someone down with him. Ruined stone throne and moonlit fir forest behind. Near-black fur, silver rim light, deep wine red. Menacing, no gore. Clearly different from the ordinary werewolf card.
Exact only text: “黑狼王”, three Traditional Chinese characters, large warm ivory Ming-style serif, centered in the bottom panel.
```

### 禁言長老

遊戲中的能力：每晚選一個人，讓對方隔天不能發言。

```text
Illustration: A stern, elderly village elder in layered slate-blue ceremonial robes, raising one finger to closed lips in a gesture of silence, the other hand resting on a carved wooden staff with a small bell tied still by cord. Dim village council hall with candlelight and a moonlit window. Cool blue-gray and muted silver with faint amber light. Dignified, waist-up. No crystal orb, clearly different from the seer card.
Exact only text: “禁言長老”, four Traditional Chinese characters, large warm ivory Ming-style serif, centered in the bottom panel with good side margins.
```

### 白狼王

遊戲中的能力：和狼隊一起襲擊，白天可以自爆並帶走一人。

```text
Illustration: A gaunt, majestic white-furred werewolf king in broad pale daylight mist at the edge of the village square, throwing off a torn ivory and ash-gray human disguise cloak to reveal himself, jaws parted in a defiant roar, both clawed arms spread wide. A slender broken silver crown, pale ice-blue eyes, cold dawn light with a fading moon behind bare trees and village roofs. White, bone and ash gray with a few dark crimson accents. Explosive energy, no gore. Clearly different from the black-furred, crimson-mantled Wolf King card.
Exact only text: “白狼王”, three Traditional Chinese characters, large warm ivory Ming-style serif, centered in the bottom panel.
```

### 馴熊師

遊戲中的能力：天亮時，左右鄰座有狼人，熊就會咆哮。

```text
Illustration: A calm, weathered adult bear tamer in a heavy fur-trimmed brown wool coat, one hand resting on the neck of a huge brown bear standing close beside them, the other holding a loose rope and a small wooden flute. The bear lifts its head and growls toward the misty village street, breath visible in the cold dawn. Timber houses and pines behind, low amber sunrise through blue fog. Deep umber, honey and slate. Tamer and bear read as one strong silhouette. No bow, clearly different from the hunter card.
Exact only text: “馴熊師”, three Traditional Chinese characters, large warm ivory Ming-style serif, centered in the bottom panel.
```

### 雪狼

遊戲中的能力：和狼隊一起襲擊，但查驗時會被當成好人。

```text
Illustration: A sleek, silent snow wolf walking on all fours through deep falling snow at night, its pale silver-blue coat almost dissolving into the blizzard, frost on its muzzle, one calm glacier-blue eye catching the light. Behind it, a line of paw prints that turns into human footprints leading back to a small village with warm windows. Icy teal, frost white and deep indigo. Quiet, beautiful and deceptive, no crown, no cloak, no gore. Clearly different from the roaring, upright White Wolf King card.
Exact only text: “雪狼”, two Traditional Chinese characters, large warm ivory Ming-style serif, centered in the bottom panel.
```

### 隱狼

遊戲中的能力：混在好人裡，認得狼隊，狼隊卻不認得隱狼。

```text
Illustration: An unassuming adult villager in a plain dark hooded wool cloak standing in a lantern-lit crowd lane, holding a smooth pale wooden human mask slightly away from the face. In the narrow gap behind the mask, one glowing amber wolf eye and a hint of gray fur and fang. The shadow cast on the timber wall behind is unmistakably a wolf. Smoky charcoal, muted plum and a single warm amber light. Tense and secretive, waist-up, no gore. Clearly different from the villager and ordinary werewolf cards.
Exact only text: “隱狼”, two Traditional Chinese characters (the first is the Traditional 隱, never 隐), large warm ivory Ming-style serif, centered in the bottom panel.
```

## 生成提示

### 狼人卡

```text
Use case: illustration-story.
Asset: ONE original portrait 2:3 tabletop role card face for the Traditional Chinese social deduction game 霧月村. Finished, flat, edge-to-edge card artwork ready to put into a game. Straight-on artwork with no camera perspective, mockup surface, hand, cast shadow, padding around the card, or additional cards.
Design a repeatable deck template. Matte black-blue, subtly fibrous printed cardstock, restrained antique pewter and warm ivory detailing. A very slim double engraved border inset about 4 percent from the canvas edges. Fine pine-needle filigree stays in the corners. At top center a small crescent moon medallion, part of a simple pointed arch framing the illustration. At the bottom, centered, a wide dark ink nameplate area around 16 percent of card height, with unobtrusive engraved dividers. Strong, calm hierarchy, one illustrated subject that reads at tabletop distance, a bold readable name. Keep all trim and text safely inset.
Role illustration: Werewolf. A formidable charcoal-furred wolf-headed figure in three-quarter bust, high above a foggy fir forest at midnight, alert eyes and a sharp silhouette under a white moon. Dusty wine-red undertones in the mist and cloth, moonlit indigo shadows, silver rim light. Handmade gouache and finely engraved ink marks, mature illustrated folk-horror from an original old mountain village, no gore. Give the subject room to breathe inside the art window.
Typography: in the lower nameplate print exactly “狼人”, two Traditional Chinese characters 狼 人, contiguous with elegant breathing room. Large crisp warm-ivory Ming-style serif characters, centered and easy to read. This is the only text on the card. No Latin text, numerals, extra marks resembling letters, watermark, stats, or game-logo imitation.
```

### 其餘角色

以狼人卡作為版型參照，每張套用下方共用提示，再接上對應的角色描述與牌名。

```text
Use case: precise-object-edit. Image 1 is the original 霧月村 Wolf card and the locked layout reference. Create ONE matching role card by changing only the illustration inside the large arch and the Traditional Chinese title in the bottom nameplate. Keep the portrait 2:3 full-bleed flat canvas, every outer double-line border and pine-needle ornament, the arch, centered crescent medallion, textured black-blue paper, engraved beige metallic ink, and dark lower nameplate geometry, line weights and placement as close to Image 1 as possible. The new name must use the same large warm ivory Ming-style serif lettering, centered at the same height, with good side margins. Render only the specified title, with no other text of any kind. The replacement must be a mature matte gouache and intaglio illustration with visible printed grain and hand-engraved details in the same moonlit folk-horror mountain village as Image 1. Big readable bust or waist-up silhouette, one subject, restrained near-black shadows and warm gray silver highlights, subtle colored air, enough detail to feel tactile. The result is finished tabletop game artwork, neither a mockup nor a card photographed on an external surface. No logos, watermarks, letters elsewhere, gore, or perspective.
```

#### 預言家

```text
New central illustration: A silver-haired elderly seer in textured indigo robes, eyes thoughtful, holding one round crystal scrying orb near chest height. Violet moonlit cloudy reflections inside the orb. Old stone observatory and a high window joining the same misty village roofs and night sky. Pale lavender and smoky violet accents against navy and charcoal. Strong recognizable figure and hands holding the sphere naturally.
Exact card name: “預言家”. Render the characters 預 言 家 (the first is the Traditional 預) contiguously as “預言家” in the centered bottom nameplate, with the original name completely replaced.
```

#### 守衛

```text
New central illustration: A vigilant human village guard in worn mail and a weathered blue-green mantle. A large upright iron-bound shield with a simple engraved crescent is prominent in the lower foreground. The sentinel stands at the heavy wooden gate with cold fog and pines behind. Quiet resolve, oxidized teal and slate accents, silver edge light. Grounded human armor and a defensive posture.
Exact card name: “守衛”. Render the characters 守 衛 (the second is the Traditional 衛) contiguously as “守衛” in the centered bottom nameplate, with the original name completely replaced.
```

#### 村民

```text
New central illustration: An ordinary middle-aged woman of the village in rough linen apron and a familiar headscarf, prominent on the card, carrying a single old bronze lantern with a warm amber flame at waist level. Her expression is quiet and alert. Behind her, one occupied timber cottage in the moonlit village, muted warm honey windows and rolling blue-black fog. Earthy walnut cloth and golden lamplight distinguish her from all magical or armored roles.
Exact card name: “村民”. Render the characters 村 民 contiguously as “村民” in the centered bottom nameplate, with the original name completely replaced.
```

#### 女巫

```text
New central illustration: An enigmatic adult herbalist with long braided black hair, rough dark green robes and an aged silver clasp. In her hands, two small distinct stoppered glass potions, one gleaming pale celadon and the other muted plum. Hints of dried herbs and a timber apothecary workspace in the shadows, a strip of moonstruck village roof through the window. Subtle warm jade and weathered green pigments, no orb, no flamboyant hat.
Exact card name: “女巫”. Render the characters 女 巫 contiguously as “女巫” in the centered bottom nameplate, with the original name completely replaced.
```

#### 獵人

```text
New central illustration: A rugged adult forest tracker in a worn leather coat and a fur-lined mantle, looking back over one shoulder at a fog-laced pine trail above the same village. A curved wooden hunting bow rests against the shoulder and a few fletchings show, in a relaxed pose. The person and distinctive silhouette stay large and recognizable. Muted russet, ochre and copper from the undergrowth against cool charcoal navy shadows.
Exact card name: “獵人”. Render the characters 獵 人 (the first is the Traditional 獵, never 猎) contiguously as “獵人” in the centered bottom nameplate, with the original name completely replaced.
```

#### 騎士

```text
Use case: precise-object-edit. Input image 1 is the locked layout template for the physical tabletop deck 霧月村. Make one matching portrait 2:3 role face with the exact same flat full-bleed deck layout. Change only the artwork inside the pointed arch, and the Traditional Chinese role name inside the bottom plaque. Preserve the graphite navy fibrous stock, thin antique brass double border, corner fir filigree, arch, tiny crescent medallion at top, plaque rules and ornaments, type style and positions. Use mature finely engraved ink and matte gouache with tactile grain, small highlights and deep moonlit blue-black shadows, like the image. One large clear character in the original dark mountain village, not a photographed mockup. No additional text, gore, logos or marks.
Artwork in the arch: A young adult woman knight with shoulder-length windswept black hair and brushed, silver-blue late medieval ceremonial plate over cloth, holding a sheathed sword upright at her side. Her other arm supports a folded dark blue pennant. She stands beneath a stone arch over the village path in diffuse winter moonlight. Calm confident face, large waist-up composition with a clear silhouette. Steel blue, antique ivory and restrained glints. No shield, no fighting pose.
Exact only text: “騎士”. Typeset the Traditional Chinese characters 騎 士 contiguously as “騎士”, in large warm ivory Ming-style serif type, centered in the same bottom plaque. Fully replace “狼人”.
```

#### 愚者

```text
Use case: precise-object-edit. Input image 1 is the locked layout template for the physical tabletop deck 霧月村. Make one matching portrait 2:3 role face with the exact same flat full-bleed deck layout. Change only the artwork inside the pointed arch, and the Traditional Chinese role name inside the bottom plaque. Preserve the graphite navy fibrous stock, thin antique brass double border, corner fir filigree, arch, tiny crescent medallion at top, plaque rules and ornaments, type style and positions. Use mature finely engraved ink and matte gouache with tactile grain, small highlights and deep moonlit blue-black shadows, like the image. One large clear character in the original dark mountain village, not a photographed mockup. No additional text, gore, logos or marks.
Artwork in the arch: A traveling village storyteller with pale brown windblown curls, a gently wry smile and a weathered patchwork indigo-and-dusty-plum hood with two small brass bells. They hold a little wooden puppet on a short handle. An empty moonlit market lane and distant lanterns behind. Waist-up, quietly mischievous, grounded folkloric clothing, cool slate mauve and amber accents. No exaggerated bright clown costume.
Exact only text: “愚者”. Typeset the Traditional Chinese characters 愚 者 contiguously as “愚者”, in large warm ivory Ming-style serif type, centered in the same bottom plaque. Fully replace “狼人”.
```
