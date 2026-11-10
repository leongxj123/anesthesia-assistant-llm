# 麻醉科会诊助手

基于循证医学的 **麻醉科会诊意见生成与医学问答** AI Native Web 应用。  
面向传智杯「AI WEB 网页开发挑战赛」：融合大模型、**DeepSeek Tool Calls Agent** 与 **DeepSeek / 秘塔 / PubMed 三源文献检索**，辅助麻醉科医师高效完成术前会诊草稿与围术期问答。

> **免责声明**：输出由 AI 辅助生成，仅供临床参考，不构成诊疗建议。所有临床决策须由具备执业资格的麻醉科医师独立作出。

---

## 功能亮点

- **会诊模式**：专科 Skill 约束 + Tool Calls 文献增强，生成结构化会诊意见  
- **问答模式**：围术期医学问答；文献检索可开关；总结/确认类追问自动跳过联网  
- **Tool Calls Agent**：DeepSeek function calling 调用 Search/Fetch/秘塔/PubMed；证据冲突可再核实  
- **引用质量**：相关度过滤 + junk 链接/短标题清洗 + URL 去重  
- **Vision / PDF**：`deepseek-flash` 识读检验单/病历图（OCR 清洗）；PDF 文本提取；多图可单张删除  
- **多轮对话**：官方规范拼接历史；历史带图仅保留最近 2 条以防超限  
- **结构化患者信息**：表单按**会话隔离**保存/切换，注入会诊 Skill  
- **导出**：整段对话导出 Markdown；打印为**渲染后 HTML**（可另存 PDF）  
- **演示样例**：嗜铬细胞瘤、COPD 肺叶切除、房颤华法林髋关节（欢迎页一键填入）  
- **体验与安全**：SSE 流式、思考过程、引用卡片、敏感词、免责声明、一键清空本地历史  

## 技术架构

| 层级 | 技术 |
|------|------|
| 前端 | Next.js 16（App Router）、React 19、TypeScript、Tailwind CSS 4 |
| AI 接入 | Edge Route Handlers + SSE；DeepSeek（OpenAI 兼容） |
| 检索 | DeepSeek Tool Calls（联网 Search/Fetch）+ 秘塔学术 + PubMed |
| 多模态 | deepseek-flash Vision（病历图片） |
| 领域知识 | `lib/skill-content.ts` 嵌入式麻醉会诊技能 |
| 存储 | 浏览器 localStorage（设置 / 历史；去图 + 配额保护） |

```text
UI → /api/tool-round（Agent Tool Calls）
   → /api/deepseek-search|deepseek-fetch|/api/search|/api/pubmed
   → relevance-filter / citation-quality → /api/chat → 流式会诊意见
```

## 快速开始

### 环境要求

- Node.js 20+
- DeepSeek API Key（必需）
- 秘塔 API Key（可选，用于中文文献；也可在设置页填写）

### 安装与运行

```bash
npm install
cp .env.example .env.local   # Windows 可用 copy .env.example .env.local
```

编辑 `.env.local`：

```env
DEEPSEEK_API_KEY=sk-xxx
# DEEPSEEK_API_URL=https://api.deepseek.com/v1/chat/completions
# METASO_API_KEY=xxx
```

```bash
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)。也可启动后在「API 设置」中配置密钥。

```bash
npm run test                 # 关键纯函数单测
npm run typecheck
npm run build && npm start   # 生产模式（局域网可加 -H 0.0.0.0）
```

## 使用方式（简）

1. 选择 **会诊模式**，点欢迎页样例，或填写患者表单 / 上传 `.txt` / PDF / 图片  
2. 按需开启联网检索（DeepSeek / 秘塔 / PubMed），等待 Agent 与流式生成  
3. 可「导出MD」或「打印」；追问「总结为 N 字」时将自动跳过联网  
4. 或切换 **问答模式**；生成中可点「停止生成」

完整说明见 [`docs/产品说明书.md`](docs/产品说明书.md)。

## 文档与参赛材料

| 文档 | 说明 |
|------|------|
| [产品说明书](docs/产品说明书.md) | 功能、场景、使用与适用范围 |
| [项目申报简介](docs/项目申报简介.md) | 申报四段正文 |
| [技术文档](docs/技术文档.md) | 完整技术文档（可导出 PDF） |
| [演示视频脚本](docs/演示视频脚本.md) | 5–8 分钟演示口播 |
| [评测样例与对照](docs/评测样例与对照.md) | 样例主题、期望要点与复现说明 |

## 团队信息

公开仓库请在此填写真实信息后再推送：

| 角色 | 姓名 | 备注 |
|------|------|------|
| 队员 |  | |
| 队员 |  | |
| 指导教师 |  | |

学校：　　　　　　组别：研究生组 / A / B / C（按官网规则勾选）

## 目录结构

```text
app/                 # 页面与 API Routes
  api/chat|tool-round|search|pubmed|deepseek-search|deepseek-fetch|extract
components/          # 聊天、侧栏、Agent 工作流等 UI
lib/                 # 技能库、Tool Agent、过滤、导出、历史、流解析
docs/                # 产品与参赛文档
```

## License

仅供竞赛与教学交流。商用或临床正式部署请另行评估合规与授权。
