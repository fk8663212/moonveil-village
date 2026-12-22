# 霧月村

繁體中文的 4–10 人線上狼人殺。玩家使用各自的瀏覽器加入，身分分配、聊天、行動、投票和倒數由同一台伺服器同步。

## 啟動

需要 Node.js 22 或更新版本。直接在專案資料夾執行。

```sh
node server.mjs
```

開啟 [http://localhost:3000](http://localhost:3000)，輸入暱稱後建立房間。好友在同一站輸入 6 碼房間碼，或直接開啟邀請連結。至少 4 人在線時，房主可以開局。

房間預設為基礎模式。滿 8 人在線時，房主可在大廳切換進階模式。進階模式加入女巫和獵人，守衛出現在基礎模式。

同一個區域網路內，請從伺服器電腦的區網 IP 開啟網站，例如 `http://192.168.1.12:3000`。跨網路遊玩時，可把這個資料夾部署到支援 Node.js 的主機，用 `node server.mjs` 啟動並分享主機的 HTTPS 網址。伺服器讀取 `PORT` 環境變數，預設使用 3000。若有反向代理，請讓 `/api/rooms/*/stream` 的即時串流通過代理並停用回應緩衝。

房間儲存在單一伺服器程序的記憶體，重啟時會清空。重新整理原本的分頁可恢復座位。開局前的離線座位會保留 90 秒。

## 對局流程

- 發牌 30 秒。點擊卡背即可翻開自己的身分牌，再按「我準備好了」。全員準備好或倒數結束時進入第一夜。倒數後仍可在「你的身分」翻牌。
- 基礎模式 4 人局有狼人、預言家和村民。5 人起加入守衛，7 人起有兩位狼人。
- 夜間 45 秒。狼人選擇襲擊目標，預言家查驗陣營，守衛抵擋襲擊。守衛可自守，同一人須隔夜才能再守。
- 白天討論 90 秒，房主可提前開始投票。投票 40 秒，最高票者出局。平手或無有效票時無人出局。
- 狼人全數出局時村民陣營獲勝。存活的狼人數達到村民陣營人數時狼人獲勝。結束後會公開所有身分，房主可以繼續開新一局。

### 進階模式

| 人數 | 狼人 | 預言家 | 女巫 | 獵人 | 村民 |
| --- | --- | --- | --- | --- | --- |
| 8 | 2 | 1 | 1 | 1 | 3 |
| 9 | 2 | 1 | 1 | 1 | 4 |
| 10 | 3 | 1 | 1 | 1 | 4 |

- 狼隊選完襲擊對象後，女巫有 25 秒決定用藥。每局有一瓶解藥和一瓶毒藥，每晚可用一瓶。解藥可救當夜的襲擊對象，包含自己。毒藥可讓一位其他存活玩家出局。用藥在倒數結束時生效。
- 獵人因夜間行動或白天投票出局時，有 25 秒選擇帶走一位存活玩家，或放棄反擊。反擊結算之後會重新判定勝負。

執行 `node --test` 可檢查模式門檻、發牌與身分隱私、用藥與反擊結算。

## 主視覺

[`public/assets/moonveil.webp`](public/assets/moonveil.webp) 使用內建 ImageGen 產生，並轉為 WebP。生成提示如下。

> Use case: stylized-concept. Asset: wide 3:2 background for an original Traditional Chinese Werewolf social deduction browser game called Moonveil Village. No typography. At midnight, an old gabled village in a forested mountain valley lies beneath a luminous, large full moon partly veiled by torn clouds. A distant church steeple and a small group of steep slate-roof houses with a handful of warm amber windows rise out of blue fog on the lower right. Mountaintops and layered black pines recede into the distance. The full moon is high on the right, approximately 71 percent across and 27 percent down. On the left half leave dark low-contrast midnight cloud, shadowed conifers and mist as breathing room for an overlay headline. Elegant dark fantasy book illustration, tactile painterly cinematic detail with grounded perspective, deep midnight navy and slate blue, silver moonlight, faint pale violet in the mist, pinpoint warm amber lights. The mood is ominous, still, and inviting. Bring the moon and the buildings into clear focus with dramatic depth. Artwork fills the canvas to all edges. No people, no wolves, no text, no symbols, no frames, no watermark.
