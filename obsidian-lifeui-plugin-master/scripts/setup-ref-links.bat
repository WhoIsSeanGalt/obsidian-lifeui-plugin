@echo off
REM Setup script to create symlinks to core and project-specific Obsidian references
REM Run this from anywhere: scripts\setup-ref-links.bat

REM Change to project root (parent of scripts folder)
cd /d "%~dp0\.."

echo Setting up symlinks to Obsidian references...

REM Central .ref location (four levels up from project)
set "CENTRAL_REF_ROOT=..\..\..\..\.ref"
set "CENTRAL_REF=..\..\..\..\.ref\obsidian-dev"

REM Create central .ref root if it doesn't exist
if not exist "%CENTRAL_REF_ROOT%" mkdir "%CENTRAL_REF_ROOT%"

REM Create obsidian-dev subfolder if it doesn't exist
if not exist "%CENTRAL_REF%" mkdir "%CENTRAL_REF%"

REM Ensure plugins and themes folders exist
if not exist "%CENTRAL_REF%\plugins" mkdir "%CENTRAL_REF%\plugins"
if not exist "%CENTRAL_REF%\themes" mkdir "%CENTRAL_REF%\themes"

REM Check if git is available
where git >nul 2>&1
if %errorlevel% neq 0 (
    echo ERROR: git is not installed or not in PATH
    echo Please install git from https://git-scm.com/
    exit /b 1
)

REM Clone/update the 6 core repos
call :CloneOrUpdate obsidian-api https://github.com/obsidianmd/obsidian-api.git "%CENTRAL_REF%"
call :CloneOrUpdate obsidian-sample-plugin https://github.com/obsidianmd/obsidian-sample-plugin.git "%CENTRAL_REF%"
call :CloneOrUpdate obsidian-developer-docs https://github.com/obsidianmd/obsidian-developer-docs.git "%CENTRAL_REF%"
call :CloneOrUpdate obsidian-plugin-docs https://github.com/obsidianmd/obsidian-plugin-docs.git "%CENTRAL_REF%"
call :CloneOrUpdate obsidian-sample-theme https://github.com/obsidianmd/obsidian-sample-theme.git "%CENTRAL_REF%"
call :CloneOrUpdate eslint-plugin https://github.com/obsidianmd/eslint-plugin.git "%CENTRAL_REF%"

REM Project-specific plugins
for /f "tokens=1,2 delims=|" %%a in ("
obsidian-contextual-typography|https://github.com/mgmeyers/obsidian-contextual-typography
obsidian-dataview|https://github.com/blacksmithgu/obsidian-dataview
quickadd|https://github.com/chhoumann/quickadd
obsidian-kanban|https://github.com/obsidian-community/obsidian-kanban
MetaEdit|https://github.com/chhoumann/MetaEdit
obsidian-ui-tweaker|https://github.com/davidvkimball/obsidian-ui-tweaker
obsidian-tasks|https://github.com/obsidian-tasks-group/obsidian-tasks
") do (
    call :CloneOrUpdate "%%a" "%%b" "%CENTRAL_REF%\plugins"
)

REM Project-specific themes
for /f "tokens=1,2 delims=|" %%a in ("
obsidian-minimal|https://github.com/kepano/obsidian-minimal
") do (
    call :CloneOrUpdate "%%a" "%%b" "%CENTRAL_REF%\themes"
)

REM Ensure project .ref directory exists
if not exist ".ref" mkdir .ref

REM Create symlinks for each core project
call :CreateSymlink ".ref\obsidian-api" "%CENTRAL_REF%\obsidian-api" "obsidian-api"
call :CreateSymlink ".ref\obsidian-sample-plugin" "%CENTRAL_REF%\obsidian-sample-plugin" "obsidian-sample-plugin"
call :CreateSymlink ".ref\obsidian-developer-docs" "%CENTRAL_REF%\obsidian-developer-docs" "obsidian-developer-docs"
call :CreateSymlink ".ref\obsidian-plugin-docs" "%CENTRAL_REF%\obsidian-plugin-docs" "obsidian-plugin-docs"
call :CreateSymlink ".ref\obsidian-sample-theme" "%CENTRAL_REF%\obsidian-sample-theme" "obsidian-sample-theme"
call :CreateSymlink ".ref\eslint-plugin" "%CENTRAL_REF%\eslint-plugin" "eslint-plugin"

REM Ensure project .ref/plugins and .ref/themes directories exist
if not exist ".ref\plugins" mkdir .ref\plugins
if not exist ".ref\themes" mkdir .ref\themes

REM Create symlinks for each project-specific plugin
for /f "tokens=1,2 delims=|" %%a in ("
obsidian-contextual-typography|https://github.com/mgmeyers/obsidian-contextual-typography
obsidian-dataview|https://github.com/blacksmithgu/obsidian-dataview
quickadd|https://github.com/chhoumann/quickadd
obsidian-kanban|https://github.com/obsidian-community/obsidian-kanban
MetaEdit|https://github.com/chhoumann/MetaEdit
obsidian-ui-tweaker|https://github.com/davidvkimball/obsidian-ui-tweaker
obsidian-tasks|https://github.com/obsidian-tasks-group/obsidian-tasks
") do (
    call :CreateSymlink ".ref\plugins\%%a" "%CENTRAL_REF%\plugins\%%a" "%%a"
)

REM Create symlinks for each project-specific theme
for /f "tokens=1,2 delims=|" %%a in ("
obsidian-minimal|https://github.com/kepano/obsidian-minimal
") do (
    call :CreateSymlink ".ref\themes\%%a" "%CENTRAL_REF%\themes\%%a" "%%a"
)

echo.
echo Setup complete!
echo.
echo Verifying symlinks...
dir .ref /s

exit /b 0

REM Function: Clone or update a single repo
:CloneOrUpdate
set "REPO_NAME=%~1"
set "REPO_URL=%~2"
set "TARGET_DIR=%~3"

if not exist "%TARGET_DIR%\%REPO_NAME%" (
    echo Cloning %REPO_NAME%...
    cd "%TARGET_DIR%"
    git clone "%REPO_URL%" "%REPO_NAME%"
    if %errorlevel% neq 0 (
        echo ERROR: Failed to clone %REPO_NAME%
        echo Check your internet connection and try again
        cd "%~dp0\.."
        exit /b 1
    )
    cd "%~dp0\.."
) else (
    echo Updating %REPO_NAME%...
    cd "%TARGET_DIR%\%REPO_NAME%"
    git pull
    if %errorlevel% neq 0 (
        echo WARNING: Failed to update %REPO_NAME% (continuing anyway)
    )
    cd "%~dp0\.."
)
goto :eof

REM Function: Create a directory junction
:CreateSymlink
set "LINK_PATH=%~1"
set "TARGET_PATH=%~2"
set "PROJECT_NAME=%~3"

if not exist "%TARGET_PATH%" (
    echo WARNING: Target not found: %TARGET_PATH%
    echo   Skipping %PROJECT_NAME%
    goto :eof
)

if exist "%LINK_PATH%" rmdir "%LINK_PATH%"
mklink /J "%LINK_PATH%" "%TARGET_PATH%"
if errorlevel 1 (
    echo ERROR: Failed to create symlink for %PROJECT_NAME%
    exit /b 1
)
goto :eof

