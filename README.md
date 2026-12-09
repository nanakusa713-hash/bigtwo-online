# 大老二、麻將連線版

- 大老二：網址根目錄 `/`
- 台灣 16 張麻將：`/mahjong/`（有花、完整算台、聽牌提示、麥克風語音聊天）


開一個房間，把房號或邀請連結傳給朋友，最多 4 個人一起打大老二。人不夠時，空位由電腦補上。

- 規則：台灣玩法，2 最大；花色 ♠ > ♥ > ♦ > ♣；五張只有順子、葫蘆、鐵支、同花順。
- 牌局都在伺服器上判斷，每個人只看得到自己的手牌。
- 有人斷線時，輪到他 20 秒後由電腦代打；重新打開網頁會回到原本的位子。

## 放到 Render（免費）

1. 在 Render 選 **New Web Service**，連結這個 GitHub 專案。
2. Language 選 **Node**，Build Command 填 `npm install`，Start Command 填 `npm start`。
3. Instance Type 選 **Free**，按 Deploy。
4. 部署好後，用 Render 給的網址（`https://xxxx.onrender.com`）打開就能玩。

免費方案沒人用 15 分鐘會休眠，下一個人打開時要等大約一分鐘喚醒；休眠後累計分數會歸零。

## 在自己電腦上跑

```
npm install
npm start
```

然後打開 http://localhost:3000
