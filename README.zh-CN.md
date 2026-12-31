# LanDrive Community Plugins

[English](README.md) | 简体中文

## 这是什么

这里是 LanDrive 社区插件自动收录目录，会定期自动发现并整理来自公开 GitHub 仓库的社区插件。

收录由自动化流程完成，**不代表**官方审核、背书或授信。除维护者管理的下架名单 [`kill-list.json`](kill-list.json) 外，本仓库中的其他 JSON 目录文件均由脚本自动更新，请勿手工修改。

## 普通用户如何使用

- 你可以按需查阅本目录收录的社区插件信息（例如查看 [`landrive-catalog.json`](landrive-catalog.json) 或 [`directory.json`](directory.json)），并前往作者仓库了解插件说明。
- 找到需要的插件后，在 LanDrive 客户端中直接添加对应插件作者的仓库地址即可使用。
- 安装和启用任何社区插件前，请先确认其源码仓库、说明文档及所需权限。

## 插件作者如何 3 步上架

社区插件由系统自动发现，**无需**提交 Pull Request 申请收录（详见 [CONTRIBUTING.md](CONTRIBUTING.md)）。

1. **准备公开插件仓库**：在**公开**、**非 Fork**、**非归档**的 GitHub 仓库中按 LanDrive 插件目录结构存放内容，根目录提供 `landrive.repository.json`，插件目录内包含 `landrive.plugin.json`、`README.md`、`BUILD.md`、`LICENSE` 与 SVG 图标。
2. **添加仓库 Topic**：为你的 GitHub 仓库添加 `landrive-plugin` topic。
3. **推送正式版标签**：推送正式版标签（例如 `v1.0.0`），等待自动扫描完成后，在 [`status.json`](status.json) 查看收录结果。

## 问题举报与安全

- **安全漏洞或恶意行为**：请通过 [GitHub Security Advisories](https://github.com/Exlany/LanDrive-Community-Plugins/security/advisories/new) 私密报告（详见 [SECURITY.md](SECURITY.md)），切勿在公开 Issue 中披露利用细节、凭据或个人数据。
- **问题或损坏插件**：请提交 [Report a plugin](https://github.com/Exlany/LanDrive-Community-Plugins/issues/new?template=report-plugin.yml) Issue，维护者核实后会通过下架名单（[`kill-list.json`](kill-list.json)）进行处理。

---

如需了解底层目录文件说明、校验摘要算法及本地维护脚本命令，请参阅 [`docs/catalog-spec.md`](docs/catalog-spec.md)。
