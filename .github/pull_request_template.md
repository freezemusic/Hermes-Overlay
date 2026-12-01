## 做了什麼 / Summary

<!-- 一兩段說明。 -->

## 條文 / Requirements

<!-- 寫低呢個 PR 覆蓋嘅 REQUIREMENTS.md 條號（例如 R-CT-01）同／或 SPEC.md 章節（例如 SPEC §11）。
     冇產品條文就另起一行寫 none，並用一句話講原因。
     HTML 註解唔算數。未填嘅範本會令 Evidence / pr-body 失敗。 -->

- IDs:

## 證據 / Evidence

<!-- 至少一項，寫喺註解外面：
     - 改前失敗、改後通過嘅測試（測試檔名，例如 src/foo.test.js，或者 npm test / cargo test）
     - UI 改動嘅截圖或短片（.png .jpg .webp .gif .mp4 .webm，或者寫明「截圖」「錄影」）
     淨係留低呢段註解會失敗。 -->

- Evidence:

## 測試 / Test plan

- [ ] `npm test`
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml`
- [ ] （若改 UI／穿透）說明在哪裡手動看過

## 檢查 / Checklist

- [ ] 符合 R-AR-01…06（只用 `HermesClient`、路徑在 `endpoints.rs`、無 8642、demo 僅旗標）
- [ ] 沒有在 diff、截圖或說明裡出現金鑰／token／密碼
- [ ] **沒有**建立 git tag 或 GitHub Release（R-SY-05）
- [ ] UI 新字串：香港繁中原文 +（若適用）`look.js` 英文

## 相關 issue / Links

<!-- Fixes #… -->
