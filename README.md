# 星日报 · NEBULA Daily

把 Liu233jh 的 8 个小项目整合成一份「每天一期」的刊物：星图门户是主星，正刊、副刊、金句库、特刊是新据点，旧站是只挂链接的外部据点。

## 结构
- `apps/server/` 零依赖 Node 后端：静态站 + 公开数据聚合（九格/三榜/落针）+ 用户层（阶段 2）
- `apps/web/` 前端：`index.html` 星图门户，`paper.html` 正刊，`music.html` 副刊，`quotes.html` 金句库，`404.html`
- `packages/shared/` 期号（北京时间）、取数缓存与降级；`packages/quote-engine/` 公版金句库与每日一句
- `scripts/build-static.js` 烤一份今日整刊快照到 `dist/`（GitHub Pages 用）；`scripts/deploy-pages.sh` 推 gh-pages
- `docs/` 阶段报告与需求文档

## 运行
```bash
npm start          # http://localhost:8787（dev 同）
npm test           # node --test
npm run build:static
```

## 环境变量
见 `.env.example`。`ECHO_API_URL` 指向 nebula-echo 的 /api/chat，未配置时刊首语用规则模板。

## 版权
第三方 IP（春物台词、Live2D、游戏人物模型）不进本仓库，只以外部据点链接。金句全部为公版并注明出处。人物线稿「星野」为作者本人自制。
