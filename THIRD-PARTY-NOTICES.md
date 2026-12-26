# 第三方组件与许可声明

本仓库由项目作者编写的代码与文档采用 [MIT License](LICENSE) 授权。
以下第三方组件的版权归其各自作者所有，适用各自的许可证，不受本项目的 MIT 许可影响。

---

## CyberChef

| 项 | 内容 |
|---|---|
| 项目 | CyberChef（GCHQ 出品的网络数据编解码与加解密工具） |
| 版本 | v11.6.0（官方静态发布版） |
| 版权 | Crown Copyright，采用 Apache License 2.0 |
| 来源 | https://github.com/gchq/CyberChef · https://gchq.github.io/CyberChef/ |
| 许可全文 | [public/cyberchef/LICENSE](public/cyberchef/LICENSE)（Apache License 2.0） |
| 存放位置 | `public/cyberchef/` |
| 使用方式 | 以 iframe 方式嵌入本工作台的一个独立菜单页，本地静态文件提供 |

**修改说明**：本目录下的文件按 CyberChef 官方发布原样保存，未修改其源码或运行逻辑。
版本与来源记录另见 `public/cyberchef/SOURCE.md`。

**商标说明**：「CyberChef」为其权利人的名称/商标。本项目仅为技术集成，
与 GCHQ 及 CyberChef 官方无隶属、合作或背书关系。

---

## 其他依赖

运行与构建所依赖的第三方 npm 包（React、Vite、Tailwind CSS、TipTap、simple-mind-map、
qrcode、jsqr 等）不随本仓库分发，而是通过 `package.json` / `package-lock.json`
在安装时获取，各自适用其自身的开源许可证。完整清单一览可执行：

```bash
npm ls --all
```

或使用 `npx license-checker --summary` 汇总许可证类型。
