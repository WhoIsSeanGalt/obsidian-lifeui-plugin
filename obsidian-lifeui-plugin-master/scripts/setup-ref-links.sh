#!/bin/bash
# Setup script to create symlinks to core and project-specific Obsidian references
# Run this from anywhere: ./scripts/setup-ref-links.sh

# Change to project root (parent of scripts folder)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
if ! cd "$PROJECT_ROOT"; then
    echo "ERROR: Failed to change to project root: $PROJECT_ROOT"
    exit 1
fi

echo "Setting up symlinks to Obsidian references..."

# Central .ref location (four levels up from project)
CENTRAL_REF_ROOT="../../../../.ref"
CENTRAL_REF="../../../../.ref/obsidian-dev"

# Create central .ref root if it doesn't exist
if [ ! -d "$CENTRAL_REF_ROOT" ]; then
    mkdir -p "$CENTRAL_REF_ROOT"
    echo "Created central .ref directory"
fi

# Create obsidian-dev subfolder if it doesn't exist
if [ ! -d "$CENTRAL_REF" ]; then
    mkdir -p "$CENTRAL_REF"
    echo "Created obsidian-dev subfolder"
fi

# Ensure plugins and themes folders exist
mkdir -p "$CENTRAL_REF/plugins"
mkdir -p "$CENTRAL_REF/themes"

# Check if git is available
if ! command -v git &> /dev/null; then
    echo "ERROR: git is not installed or not in PATH"
    echo "Please install git from https://git-scm.com/"
    exit 1
fi

# Function: Clone or update a single repo
clone_or_update() {
    local repo_name="$1"
    local repo_url="$2"
    local target_dir="$3"
    
    if [ ! -d "$target_dir/$repo_name" ]; then
        echo "Cloning $repo_name..."
        if ! (cd "$target_dir" && git clone "$repo_url" "$repo_name"); then
            echo "ERROR: Failed to clone $repo_name"
            echo "Check your internet connection and try again"
            exit 1
        fi
    else
        echo "Updating $repo_name..."
        (cd "$target_dir/$repo_name" && git pull) || echo "WARNING: Failed to update $repo_name (continuing anyway)"
    fi
}

# Function: Create a symlink
create_symlink() {
    local link_path="$1"
    local target_path="$2"
    local project_name="$3"
    
    # Check if target exists
    if [ ! -d "$target_path" ]; then
        echo "WARNING: Target not found: $target_path"
        echo "  Skipping $project_name"
        return
    fi
    
    # Remove existing link if it exists
    if [ -L "$link_path" ] || [ -d "$link_path" ]; then
        rm -rf "$link_path"
    fi
    
    # Create symlink
    ln -s "$target_path" "$link_path"
    if [ $? -eq 0 ]; then
        echo "✓ Created symlink: $link_path -> $target_path"
    else
        echo "ERROR: Failed to create symlink for $project_name"
    fi
}

# Clone/update the 6 core repos
clone_or_update "obsidian-api" "https://github.com/obsidianmd/obsidian-api.git" "$CENTRAL_REF"
clone_or_update "obsidian-sample-plugin" "https://github.com/obsidianmd/obsidian-sample-plugin.git" "$CENTRAL_REF"
clone_or_update "obsidian-developer-docs" "https://github.com/obsidianmd/obsidian-developer-docs.git" "$CENTRAL_REF"
clone_or_update "obsidian-plugin-docs" "https://github.com/obsidianmd/obsidian-plugin-docs.git" "$CENTRAL_REF"
clone_or_update "obsidian-sample-theme" "https://github.com/obsidianmd/obsidian-sample-theme.git" "$CENTRAL_REF"
clone_or_update "eslint-plugin" "https://github.com/obsidianmd/eslint-plugin.git" "$CENTRAL_REF"

# Project-specific plugins
declare -A PROJECT_PLUGINS=(
    ["obsidian-contextual-typography"]="https://github.com/mgmeyers/obsidian-contextual-typography"
    ["obsidian-dataview"]="https://github.com/blacksmithgu/obsidian-dataview"
    ["quickadd"]="https://github.com/chhoumann/quickadd"
    ["obsidian-kanban"]="https://github.com/obsidian-community/obsidian-kanban"
    ["MetaEdit"]="https://github.com/chhoumann/MetaEdit"
    ["obsidian-ui-tweaker"]="https://github.com/davidvkimball/obsidian-ui-tweaker"
    ["obsidian-tasks"]="https://github.com/obsidian-tasks-group/obsidian-tasks"
)

# Project-specific themes
declare -A PROJECT_THEMES=(
    ["obsidian-minimal"]="https://github.com/kepano/obsidian-minimal"
)

for plugin in "${!PROJECT_PLUGINS[@]}"; do
    clone_or_update "$plugin" "${PROJECT_PLUGINS[$plugin]}" "$CENTRAL_REF/plugins"
done

for theme in "${!PROJECT_THEMES[@]}"; do
    clone_or_update "$theme" "${PROJECT_THEMES[$theme]}" "$CENTRAL_REF/themes"
done

# Ensure project .ref directory exists
mkdir -p .ref

# Define the 6 core projects
CORE_PROJECTS=(
    "obsidian-api"
    "obsidian-sample-plugin"
    "obsidian-developer-docs"
    "obsidian-plugin-docs"
    "obsidian-sample-theme"
    "eslint-plugin"
)

# Create symlinks for each core project
for project in "${CORE_PROJECTS[@]}"; do
    create_symlink ".ref/$project" "$CENTRAL_REF/$project" "$project"
done

# Create symlinks for each project-specific plugin
mkdir -p .ref/plugins
for plugin in "${!PROJECT_PLUGINS[@]}"; do
    create_symlink ".ref/plugins/$plugin" "$CENTRAL_REF/plugins/$plugin" "$plugin"
done

# Create symlinks for each project-specific theme
mkdir -p .ref/themes
for theme in "${!PROJECT_THEMES[@]}"; do
    create_symlink ".ref/themes/$theme" "$CENTRAL_REF/themes/$theme" "$theme"
done

echo ""
echo "Setup complete!"
echo ""
echo "Verifying symlinks..."

# Verify core project symlinks
echo "Core projects:"
for project in "${CORE_PROJECTS[@]}"; do
    link_path=".ref/$project"
    if [ -L "$link_path" ]; then
        echo "  ✓ $project : Symlink"
    elif [ -d "$link_path" ]; then
        echo "  ✗ $project : Regular directory (not a symlink)"
    else
        echo "  ✗ $project : Missing"
    fi
done

# Verify project-specific symlinks
echo ""
echo "Project-specific plugins:"
for plugin in "${!PROJECT_PLUGINS[@]}"; do
    link_path=".ref/plugins/$plugin"
    if [ -L "$link_path" ]; then
        echo "  ✓ $plugin : Symlink"
    elif [ -d "$link_path" ]; then
        echo "  ✗ $plugin : Regular directory (not a symlink)"
    else
        echo "  ✗ $plugin : Missing"
    fi
done

echo ""
echo "Project-specific themes:"
for theme in "${!PROJECT_THEMES[@]}"; do
    link_path=".ref/themes/$theme"
    if [ -L "$link_path" ]; then
        echo "  ✓ $theme : Symlink"
    elif [ -d "$link_path" ]; then
        echo "  ✗ $theme : Regular directory (not a symlink)"
    else
        echo "  ✗ $theme : Missing"
    fi
done


