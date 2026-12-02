# 主页微信内 WhatsApp 引导

日期：2026-12-02  
范围：landing / 销售联系 WhatsApp 入口（Hero、底栏、顾问区、续费/Pro 渠道列表）

## 核心业务规则

1. 非微信内置浏览器：点 WhatsApp → 打开 `wa.me`（与改前一致）。
2. 微信（UA 含 `MicroMessenger`）：点 WhatsApp → **不**跳转；弹出引导（复制号码 + 说明用浏览器打开）；同页微信二维码仍可用。
3. 全站销售 WhatsApp 只有这一套控件行为（`LandingWhatsAppLink`）。

## 场景

### 场景 1：普通浏览器点 Hero WhatsApp

- **前置**：系统浏览器打开主页
- **操作**：点 Hero「WhatsApp 咨询」
- **预期**：进入 / 打开 `https://wa.me/351925736572`；不出现微信引导弹层
- **数据**：无服务端写入

### 场景 2：模拟微信内点 Hero WhatsApp

- **前置**：主页；将 UA 设为含 `MicroMessenger`
- **操作**：点 Hero WhatsApp
- **预期**：出现「微信里打不开 WhatsApp」引导；展示号码；可点「复制号码」
- **异常恢复**：关弹层后页面仍可用；微信二维码区不受影响

### 场景 3：模拟微信内点顾问区 WhatsApp

- **前置**：同场景 2，滚到联系区
- **操作**：点顾问面板 WhatsApp 行
- **预期**：同一套引导弹层；号码为该联系人 display

### 场景 4：底栏 WhatsApp（窄屏）

- **前置**：窄视口主页 + 模拟微信 UA
- **操作**：点底部 WhatsApp
- **预期**：同上引导，不跳转

### 场景 5：回归 — 微信二维码 / 微信号

- **前置**：主页联系区
- **操作**：查看二维码；非微信环境点 WhatsApp 仍可走 wa.me
- **预期**：二维码与文案仍在；普通浏览器 WhatsApp 行为未破坏

## 实际测试结果

| 场景 | 结果 | 说明 |
|---|---|---|
| 1 普通浏览器 Hero | 【已验证】pass | `defaultPrevented=false`，无引导层 |
| 2 模拟微信 Hero | 【已验证】pass | 弹出葡语文案引导 + 号码 + 复制按钮 |
| 3 顾问区 WhatsApp | 【已验证】pass | 同引导；复制后「Copiado」；二维码仍在 |
| 4 底栏 WhatsApp | 【已验证】pass | 窄屏 + 微信 UA 拦截并同引导 |
| 5 微信二维码回归 | 【已验证】pass | `qrPresent=true` |

基址：`http://127.0.0.1:3002`（feature 分支，非 :3000）
