# 霧月村

繁體中文的 4–16 人狼人殺，可以線上玩，也可以面對面玩。玩家使用各自的瀏覽器加入，身分分配、聊天、行動、投票和倒數由同一台伺服器同步。

## 啟動

需要 Node.js 22 或更新版本。直接在專案資料夾執行。

```sh
node server.mjs
```

開啟 [http://localhost:3000](http://localhost:3000)，輸入暱稱後建立房間。好友在同一站輸入 6 碼房間碼，或直接開啟邀請連結。至少 4 人在線時，房主可以開局。

在房間按「邀請好友」可顯示 QR Code。好友掃描後，房間碼會自動帶入加入頁。QR Code 使用目前的遊戲網址，跨裝置時請從其他玩家可連線的區網或公開網址開啟房間。

QR Code 由隨專案提供的 qrcode-generator 2.0.4 在瀏覽器內產生。[上游專案](https://github.com/kazuhikoarase/qrcode-generator) · [MIT 授權](public/vendor/qrcode.LICENSE.txt)

房主可在大廳開啟「角色配置」，預覽板子並設定這局的座位數與角色。

同一個區域網路內，請從伺服器電腦的區網 IP 開啟網站，例如 `http://192.168.1.12:3000`。跨網路遊玩時，可把這個資料夾部署到支援 Node.js 的主機，用 `node server.mjs` 啟動並分享主機的 HTTPS 網址。伺服器讀取 `PORT` 環境變數，預設使用 3000。若有反向代理，請讓 `/api/rooms/*/stream` 的即時串流通過代理並停用回應緩衝。

房間儲存在單一伺服器程序的記憶體，重啟時會清空。重新整理原本的分頁可恢復座位。分頁關掉後，可在同一個瀏覽器按首頁的「回到上一局」。換瀏覽器或手機時，用相同房間碼和暱稱加入，就能取回已離線的座位。開局前的離線座位會保留 90 秒。同一座位最多同時開啟 3 個連線，超過時會中斷最舊的一個。

## 面對面，主機當天神

建立房間時選「面對面，主機當天神」，建立房間的裝置就會變成主機。主機放在桌上，不占座位，所有人都用自己的手機掃 QR Code 加入。

- 主機用中文語音唸流程，並顯示目前階段。夜晚依序叫守衛、狼人、狼美人、石像鬼、守墓人、預言家、禁言長老和女巫，只叫這副板子有的角色。被叫到的人在手機上選擇，其他人閉眼。
- 出局的角色照樣會被叫到，並等待隨機的 16–23 秒。主機和其他人的手機不會顯示誰在行動或剩餘時間。行動的人最多有 50 秒。
- 預言家和石像鬼當場看到查驗結果，選定後不能更改。
- 板子有馴熊師時，主機每天天亮會公布熊有沒有咆哮，咆哮時播放熊吼。
- 天亮後主機公布誰出局，投票後公布結果和票型。這兩個畫面停留 15 秒，也可以按「繼續」。
- 預設為輪流發言、不限時，由主機按「下一位」。可在「討論設定」更改。
- 手機上的身分牌預設蓋著，按「查看身分」才會翻開。只有主機會發出聲音。
- 主機斷線滿 15 秒時，會暫時由一位在線玩家控制流程，主機回來後自動接回。主機按「離開」會關閉房間。
- 第一次使用請在大廳按「試聽語音」。語音由主機的瀏覽器提供，裝置需要有中文語音。

## 角色配置

基礎模式適用於 4–10 人，5 人起有守衛，7 人起有兩位狼人。滿 8 人在線可選擇 8–10 人的進階模式，配置預言家、女巫、獵人及兩位狼人，10 人時增為三位狼人。

可先選固定人數的板子再邀請玩家。固定板子按牌數提供座位，人數到齊且全員在線即可開始。以下組合參考維基學院的板子表，各局使用《霧月村》的夜間、發言、投票及勝利規則。 [維基學院的板子配置](https://zh.wikiversity.org/zh-tw/狼人殺/板子)

| 板子 | 狼人 | 特殊角色各一張 | 村民 |
| --- | --- | --- | --- |
| 六人守衛板 | 2 | 預言家、守衛 | 2 |
| 六人獵人板 | 2 | 預言家、獵人 | 2 |
| 八人騎士板 | 3 | 預言家、守衛、騎士 | 2 |
| 九人預女獵 | 3 | 預言家、女巫、獵人 | 3 |
| 十人預女獵 | 3 | 預言家、女巫、獵人 | 4 |
| 十人愚者板 | 3 | 預言家、女巫、獵人、愚者 | 3 |
| 十二人標準板 | 4 | 預言家、女巫、獵人、愚者 | 4 |
| 狼美人騎士 | 3 | 狼美人、預言家、女巫、騎士、守衛 | 4 |
| 石像鬼守墓人 | 3 | 石像鬼、預言家、女巫、獵人、守墓人 | 4 |
| 黑狼王禁言長老 | 3 | 黑狼王、預言家、女巫、獵人、禁言長老 | 4 |
| 馴熊師白狼王 | 3 | 白狼王、預言家、女巫、守衛、馴熊師 | 4 |
| 雪狼隱狼 | 2 | 雪狼、隱狼、預言家、女巫、獵人、騎士 | 4 |
| 十四人雪狼騎士 | 3 | 雪狼、預言家、女巫、獵人、守衛、騎士 | 5 |
| 十五人黑狼王隱狼 | 3 | 黑狼王、隱狼、預言家、女巫、獵人、守衛、禁言長老 | 5 |
| 十六人群狼之夜 | 2 | 白狼王、雪狼、隱狼、預言家、女巫、獵人、守衛、騎士、馴熊師 | 5 |

超過 10 人時，請先選好板子再讓其他人加入，因為基礎模式和進階模式最多 10 人。13 人局請用自訂板子。十四到十六人的板子由本專案自行搭配。

自訂板子可配置 4–16 張牌。至少放入一張狼人陣營牌，並讓狼人陣營少於村民陣營。每個特殊角色各最多一張。牌數至少涵蓋已入座的玩家。

## 對局流程

- 發牌 30 秒。點擊卡背即可翻開自己的身分牌，再按「我準備好了」。全員準備好或倒數結束時進入第一夜。倒數後仍可在「你的身分」翻牌。
- 夜間 45 秒。狼人點選座位時，隊友就會看到暫選目標。按「確認襲擊」後才計入狼票。最高票者成為襲擊目標，最高票平手時從並列者隨機選一位。整隊沒有襲擊票時，當晚沒有狼襲。
- 預言家可在夜間查驗陣營，守衛可抵擋狼襲。守衛可自守，同一人須隔夜才能再守。夜間無人出局時，天亮會顯示「平安夜」。
- 白天預設自由討論 90 秒。房主可在大廳的「討論設定」切換為輪流發言，並設定 5–180 秒。自由討論設定全體時間，輪流發言設定每人時間（預設 45 秒）。
- 面對面玩時，可在「討論設定」勾選「發言不限時」。討論、平票發言和遺言都不倒數，由發言者或房主推進，離線玩家也不會被略過。夜間行動和投票仍有倒數。
- 階段切換、換人發言和倒數剩 10 秒時會播放提示音，每個人可各自開關。所有裝置只在公開事件發出相同聲音，不會透露誰有夜間行動。
- 輪流發言依座位順序進行，從昨夜被狼殺死者的下一位開始，繞一圈。沒有人被狼殺死時（平安夜或只有人被毒死）從第一個座位開始。座位順序預設是加入房間的順序，房主可在大廳按「調整座位」，照實際坐的方向依序點每個人。只有目前的發言者能在廣場送出訊息。發言者可按「發言完畢」，時間到也會交棒。交棒時會略過出局或離線的座位，最後一位完成後進入投票。
- 投票 40 秒，房主可提前開始投票。最高票者出局。最高票平手時，並列玩家依座位各發言一次，自由討論局每人 30 秒，輪流發言局使用房主設定的每人時間。
- 平票發言結束後重投 40 秒。有投票權的玩家只能投給仍在場的平票候選人，也可棄票。重投再次平手或投票無有效票時，無人出局。首輪和重投的票型都會在各輪結算後公開於「投票紀錄」。
- 被放逐的玩家有 30 秒在村莊廣場留下遺言，可按「遺言完畢」提早結束。若放逐的是獵人或黑狼王，遺言結束後會進入反擊。
- 房主可在對局中按「暫停遊戲」凍結當前倒數、行動和聊天，再按「繼續遊戲」接著進行。暫停時房主斷線，控制權會立即交給在線的玩家。其他對局階段斷線滿 15 秒才會移交，重新整理不會失去房主身分。
- 狼人全數出局時村民陣營獲勝。存活的狼人數達到村民陣營人數時狼人獲勝。結束後會公開所有身分，房主可以繼續開新一局。

### 特殊角色

- 狼隊選完襲擊對象後，女巫有 25 秒決定用藥。每局有一瓶解藥和一瓶毒藥，每晚可用一瓶。守衛優先抵擋襲擊，女巫可救當夜仍遭襲擊的目標，包含自己。毒藥可讓一位其他存活玩家出局。用藥在倒數結束時生效。
- 獵人因狼襲、毒藥或白天投票出局時，有 25 秒選擇帶走一位存活玩家，或放棄反擊。反擊結算之後會重新判定勝負。
- 騎士可在白天討論時發起一次公開決鬥。挑中狼人時，該狼人出局，結算後進入夜晚。挑中村民陣營時，騎士出局，結算後討論繼續。 [維基學院的騎士規則](https://zh.wikiversity.org/wiki/狼人殺/遊戲角色/騎士)
- 愚者首次在投票中被放逐時公開身分、留在場上，往後只保留發言權。這張牌的原型是維基學院的「白痴」。 [維基學院的角色規則](https://zh.wikiversity.org/wiki/狼人殺/遊戲角色/白痴)
- 狼美人在同一段夜間倒數內分別提交襲擊與魅惑。同一人須隔夜才能再次魅惑。狼美人因投票、毒藥或獵人反擊出局時，當前魅惑對象也會出局。若騎士在決鬥中擊敗狼美人，魅惑對象留在場上。 [狼美人各板子規則](https://zh.wikiversity.org/wiki/狼人殺/遊戲角色/狼美人)
- 石像鬼屬於狼人陣營，和狼隊互不相認，每晚可私下查驗一人的確切身分。其餘狼人都出局後，石像鬼可在同一晚分別提交襲擊與查驗。 [石像鬼規則](https://langrensha.net/news/20240905-5.html)
- 守墓人從第二晚起在自己的身分區看到上一個白天被投票放逐者的陣營。 [守墓人規則](https://zh.wikiversity.org/wiki/狼人殺/遊戲角色/守墓人)
- 黑狼王和狼隊一起襲擊。因投票、毒藥或獵人反擊出局時，可像獵人一樣帶走一位存活玩家。黑狼王帶走獵人時，獵人也能再反擊。在騎士決鬥中出局，或隨狼美人出局時，不能反擊。
- 禁言長老每晚可選一位其他玩家，不能連續兩晚選同一人。天亮時公布誰被禁言。對方當天的討論和平票發言都會跳過，但仍可投票，被放逐時也能留遺言。被禁言的人若當晚出局則不公布。
- 白狼王和狼隊一起襲擊。白天討論時可自爆，帶走一位狼隊以外的玩家，當天不投票，直接進入夜晚。兩人都沒有遺言。被帶走的獵人仍可反擊。被禁言時也能自爆。平票發言和投票時不能自爆，因投票、毒藥或反擊出局時不能帶人。
- 馴熊師的熊在每天天亮時判斷左右兩側最近的存活玩家，其中有狼人陣營就會咆哮，包含石像鬼，但不包含雪狼和隱狼。夜裡出局的人先跳過，天亮後才被反擊帶走的人不影響當天結果。結果每天公開，但不說誰是馴熊師。馴熊師出局後一律公布「熊沒有咆哮」。左右依大廳的座位順序計算，頭尾相接。
- 雪狼和狼隊一起睜眼、一起襲擊。預言家查驗、熊的判斷和守墓人看到的結果都會把雪狼當成好人。石像鬼仍會看到確切身分。騎士決鬥時雪狼照樣出局。 [雪狼規則](https://zh.wikiversity.org/wiki/狼人殺/遊戲角色/雪狼_(凹嗚狼人殺))
- 隱狼知道狼隊是誰，狼隊不知道隱狼是誰，也可能襲擊隱狼。查驗結果和雪狼相同，騎士決鬥也照樣出局。夜裡不跟狼隊一起行動，狼隊全部出局後才接手襲擊。天神模式中，這時聽到「狼人請睜眼」就換隱狼睜眼。隱狼有「和狼隊互不相認」與「單向認得狼隊」兩種玩法，本遊戲採後者。 [隱狼規則](https://zh.wikiversity.org/wiki/狼人殺/遊戲角色/隱狼)

執行 `node --test` 可檢查伺服器連線與重連、板子門檻與發牌、輪流發言、投票與遺言、暫停與繼續、身分隱私及特殊角色的結算。

## 主視覺

### 新角色卡面

雪狼、隱狼、白狼王、馴熊師、黑狼王和禁言長老的卡面規格與生成提示詞見[卡面說明](public/assets/cards/README.md#待補美術)。

狼美人、石像鬼和守墓人的卡面由內建 ImageGen 依現有牌框生成，再轉成 WebP。每張圖使用下列提示詞，將 `{subject}` 與 `{title}` 換成對應內容。

```text
Use case: stylized-concept. Asset type: a single original portrait-format 2:3 face of a printed Moonveil Village role card, as flat full-bleed artwork. Match the supplied card’s charcoal paper grain, fine antique gold double border, corner pine sprigs, crescent medallion, arched illustration and dark bottom title panel. Keep the frame on all four sides and make the new subject distinct and legible at thumbnail size. Restrained painterly detail and naturalistic matte shading. No other lettering, logos, watermark, perspective mockup, or outer margins.
Input image: visual reference for this deck's frame and lettering. Replace its character, illustration and title with the new role.
Subject: {subject}
Text (verbatim): “{title}”. Use exactly these three Traditional Chinese characters, centered in large warm ivory lettering in the bottom title panel.
```

| `{title}` 與卡面 | 參考卡面 | `{subject}` |
| --- | --- | --- |
| [狼美人](public/assets/cards/wolf-beauty.webp) | 女巫 | A composed adult woman in a high-collared wine-red cloak holds a thorned rose. In a moonlit winter manor woods, a faint wolf-shaped shadow falls behind her. Muted burgundy, black and antique gold. |
| [石像鬼](public/assets/cards/gargoyle.webp) | 騎士 | A weathered winged gargoyle of slate stone crouches on a village bell tower high above the mist, with folded wings and a focused, watchful posture. Cool silver moonlight, aged stone and deep dusk violet. |
| [守墓人](public/assets/cards/gravekeeper.webp) | 騎士 | A weathered village gravekeeper in a heavy earth-toned coat tends a quiet graveyard, carrying a warm lantern beside mossy headstones and cypress silhouettes. Amber lantern light against blue-green mist. A humane, solemn figure. |

### 村莊背景

[`public/assets/moonveil.webp`](public/assets/moonveil.webp) 使用內建 ImageGen 產生，並轉為 WebP。生成提示如下。

> Use case: stylized-concept. Asset: wide 3:2 background for an original Traditional Chinese Werewolf social deduction browser game called Moonveil Village. No typography. At midnight, an old gabled village in a forested mountain valley lies beneath a luminous, large full moon partly veiled by torn clouds. A distant church steeple and a small group of steep slate-roof houses with a handful of warm amber windows rise out of blue fog on the lower right. Mountaintops and layered black pines recede into the distance. The full moon is high on the right, approximately 71 percent across and 27 percent down. On the left half leave dark low-contrast midnight cloud, shadowed conifers and mist as breathing room for an overlay headline. Elegant dark fantasy book illustration, tactile painterly cinematic detail with grounded perspective, deep midnight navy and slate blue, silver moonlight, faint pale violet in the mist, pinpoint warm amber lights. The mood is ominous, still, and inviting. Bring the moon and the buildings into clear focus with dramatic depth. Artwork fills the canvas to all edges. No people, no wolves, no text, no symbols, no frames, no watermark.
