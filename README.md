# Irio Windows

BYOK AI 聊天应用的 Windows 项目，使用 Kotlin 和 Compose Desktop。Android 项目独立维护于 [Irio-Android](https://github.com/Mirikawww/Irio-Android)。

## 开发

需要 JDK 21；不依赖 Android SDK。

```powershell
.\gradlew.bat :desktop:compileKotlin
.\gradlew.bat :desktop:test
.\gradlew.bat :desktop:run
```

模型目录：`python scripts/generate-catalog.py`，仅更新本项目的 Windows 资源。

本仓库从原 Irio 仓库拆分并保留原有提交历史，版本号在 `gradle.properties` 中独立维护。
