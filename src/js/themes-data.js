// Theme palettes: the original openMibBrowser theme plus openTypora's 36-theme collection.
// Each theme ships light and dark palettes that are mapped to app CSS variables at runtime.
(function () {
  const App = (window.App = window.App || {});

  const themes = [
  {
    "id": "coconut",
    "name": "经典暖白",
    "description": "温暖的椰白画布与蔚蓝强调色（默认）",
    "light": {
      "background": "#f7f5f2",
      "foreground": "#1e1919",
      "panel": "#ffffff",
      "border": "#e5e0d9",
      "muted": "#857f79",
      "primary": "#0061fe"
    },
    "dark": {
      "background": "#111214",
      "foreground": "#f2f0ed",
      "panel": "#1a1c20",
      "border": "#2b2f36",
      "muted": "#96928c",
      "primary": "#5b9cff"
    }
  },
  {
    "id": "default",
    "name": "默认",
    "description": "简洁明亮的现代风格",
    "light": {
      "background": "#ffffff",
      "foreground": "#17171c",
      "panel": "#f6f6f8",
      "border": "#e5e6eb",
      "muted": "#6f717c",
      "primary": "#4f46e5"
    },
    "dark": {
      "background": "#0c0c11",
      "foreground": "#e8e8ee",
      "panel": "#15151d",
      "border": "#272732",
      "muted": "#9a9caa",
      "primary": "#818cf8"
    }
  },
  {
    "id": "github",
    "name": "GitHub",
    "description": "GitHub 文档经典配色",
    "light": {
      "background": "#ffffff",
      "foreground": "#1f2328",
      "panel": "#f6f8fa",
      "border": "#d0d7de",
      "muted": "#656d76",
      "primary": "#0969da"
    },
    "dark": {
      "background": "#0d1117",
      "foreground": "#e6edf3",
      "panel": "#161b22",
      "border": "#30363d",
      "muted": "#8b949e",
      "primary": "#58a6ff"
    }
  },
  {
    "id": "sepia",
    "name": "羊皮纸",
    "description": "温暖护眼的纸感阅读色",
    "light": {
      "background": "#f8f3e9",
      "foreground": "#3b3123",
      "panel": "#f1e9db",
      "border": "#ddd0ba",
      "muted": "#7a6a55",
      "primary": "#b45309"
    },
    "dark": {
      "background": "#1f1a14",
      "foreground": "#ebe1d0",
      "panel": "#292218",
      "border": "#3d3327",
      "muted": "#a6957f",
      "primary": "#d9a066"
    }
  },
  {
    "id": "nord",
    "name": "北欧",
    "description": "低饱和的冷静蓝灰色调",
    "light": {
      "background": "#eceff4",
      "foreground": "#2e3440",
      "panel": "#e5e9f0",
      "border": "#d8dee9",
      "muted": "#4c566a",
      "primary": "#5e81ac"
    },
    "dark": {
      "background": "#2e3440",
      "foreground": "#eceff4",
      "panel": "#3b4252",
      "border": "#434c5e",
      "muted": "#9aa5b8",
      "primary": "#88c0d0"
    }
  },
  {
    "id": "solarized",
    "name": "日光",
    "description": "Solarized 经典护眼色",
    "light": {
      "background": "#fdf6e3",
      "foreground": "#586e75",
      "panel": "#eee8d5",
      "border": "#dcd5c1",
      "muted": "#93a1a1",
      "primary": "#268bd2"
    },
    "dark": {
      "background": "#002b36",
      "foreground": "#93a1a1",
      "panel": "#073642",
      "border": "#0f4a57",
      "muted": "#839496",
      "primary": "#2aa198"
    }
  },
  {
    "id": "rose",
    "name": "樱花",
    "description": "柔和粉调的轻松氛围",
    "light": {
      "background": "#fff7f9",
      "foreground": "#3d2b33",
      "panel": "#fdf0f4",
      "border": "#f3dbe2",
      "muted": "#9a7683",
      "primary": "#e11d74"
    },
    "dark": {
      "background": "#1a1216",
      "foreground": "#f3e6ec",
      "panel": "#241820",
      "border": "#3a2630",
      "muted": "#b08b9c",
      "primary": "#f472b6"
    }
  },
  {
    "id": "ocean",
    "name": "海洋",
    "description": "清透的蓝青色海风感",
    "light": {
      "background": "#f7fbff",
      "foreground": "#0f2a3d",
      "panel": "#e8f3fb",
      "border": "#cfe3f2",
      "muted": "#5b7a8c",
      "primary": "#0369a1"
    },
    "dark": {
      "background": "#08151f",
      "foreground": "#e0f2fe",
      "panel": "#0f2433",
      "border": "#1e3f53",
      "muted": "#8fb3c7",
      "primary": "#38bdf8"
    }
  },
  {
    "id": "forest",
    "name": "森林",
    "description": "自然清新的草木绿",
    "light": {
      "background": "#f8fbf7",
      "foreground": "#1c2b1f",
      "panel": "#eaf3e8",
      "border": "#d2e3d0",
      "muted": "#5f7a63",
      "primary": "#15803d"
    },
    "dark": {
      "background": "#0c1510",
      "foreground": "#e2f4e7",
      "panel": "#14251a",
      "border": "#284433",
      "muted": "#98b5a1",
      "primary": "#4ade80"
    }
  },
  {
    "id": "dracula",
    "name": "德古拉",
    "description": "经典暗黑紫红配色",
    "light": {
      "background": "#f7f7fb",
      "foreground": "#282a36",
      "panel": "#edeef5",
      "border": "#d6d9e6",
      "muted": "#6b7280",
      "primary": "#7c3aed"
    },
    "dark": {
      "background": "#282a36",
      "foreground": "#f8f8f2",
      "panel": "#21222c",
      "border": "#44475a",
      "muted": "#6272a4",
      "primary": "#bd93f9"
    }
  },
  {
    "id": "monokai",
    "name": "莫诺凯",
    "description": "高对比的代码编辑器风格",
    "light": {
      "background": "#fffdf6",
      "foreground": "#272822",
      "panel": "#f4f1e8",
      "border": "#ddd8c8",
      "muted": "#74705d",
      "primary": "#e05d44"
    },
    "dark": {
      "background": "#272822",
      "foreground": "#f8f8f2",
      "panel": "#1e1f1c",
      "border": "#49483e",
      "muted": "#75715e",
      "primary": "#f92672"
    }
  },
  {
    "id": "one-dark",
    "name": "墨夜",
    "description": "Atom One Dark 灵感深色",
    "light": {
      "background": "#fafafa",
      "foreground": "#2f333d",
      "panel": "#eff1f4",
      "border": "#d5d9e0",
      "muted": "#717171",
      "primary": "#4078f2"
    },
    "dark": {
      "background": "#282c34",
      "foreground": "#abb2bf",
      "panel": "#21252b",
      "border": "#3a404a",
      "muted": "#7f848e",
      "primary": "#61afef"
    }
  },
  {
    "id": "tokyo-night",
    "name": "东京夜",
    "description": "霓虹都市的蓝紫夜色",
    "light": {
      "background": "#f1f3fb",
      "foreground": "#343b58",
      "panel": "#e6e9f5",
      "border": "#c8cfe6",
      "muted": "#6c7396",
      "primary": "#34548a"
    },
    "dark": {
      "background": "#1a1b26",
      "foreground": "#c0caf5",
      "panel": "#16161e",
      "border": "#3b4261",
      "muted": "#787c99",
      "primary": "#7aa2f7"
    }
  },
  {
    "id": "catppuccin",
    "name": "猫布奇诺",
    "description": "柔和粉彩的奶油色调",
    "light": {
      "background": "#eff1f5",
      "foreground": "#4c4f69",
      "panel": "#e6e9ef",
      "border": "#ccd0da",
      "muted": "#6c6f85",
      "primary": "#8839ef"
    },
    "dark": {
      "background": "#1e1e2e",
      "foreground": "#cdd6f4",
      "panel": "#181825",
      "border": "#45475a",
      "muted": "#a6adc8",
      "primary": "#cba6f7"
    }
  },
  {
    "id": "gruvbox",
    "name": "复古暖色",
    "description": "Gruvbox 暖黄复古质感",
    "light": {
      "background": "#fbf1c7",
      "foreground": "#3c3836",
      "panel": "#f3e7c9",
      "border": "#dbcfa7",
      "muted": "#7c6f64",
      "primary": "#af3a03"
    },
    "dark": {
      "background": "#282828",
      "foreground": "#ebdbb2",
      "panel": "#1d2021",
      "border": "#504945",
      "muted": "#a89984",
      "primary": "#fabd2f"
    }
  },
  {
    "id": "ayu",
    "name": "阿育",
    "description": "轻盈明快的琥珀点缀",
    "light": {
      "background": "#fafafa",
      "foreground": "#5c6773",
      "panel": "#f0f1f2",
      "border": "#d9dde2",
      "muted": "#828c99",
      "primary": "#ff9940"
    },
    "dark": {
      "background": "#0b0e14",
      "foreground": "#bfbdb6",
      "panel": "#131721",
      "border": "#2d3642",
      "muted": "#8c929e",
      "primary": "#e6b450"
    }
  },
  {
    "id": "material",
    "name": "材料设计",
    "description": "Google Material 蓝绿配色",
    "light": {
      "background": "#fafafa",
      "foreground": "#263238",
      "panel": "#eef1f3",
      "border": "#d0d9dd",
      "muted": "#687a82",
      "primary": "#00796b"
    },
    "dark": {
      "background": "#263238",
      "foreground": "#eeffff",
      "panel": "#1e272c",
      "border": "#37474f",
      "muted": "#607d8b",
      "primary": "#82aaff"
    }
  },
  {
    "id": "cobalt",
    "name": "钴蓝",
    "description": "沉稳理性的深海钴蓝",
    "light": {
      "background": "#f7f9fc",
      "foreground": "#1b2a4a",
      "panel": "#eef3fa",
      "border": "#d3deee",
      "muted": "#5d7192",
      "primary": "#0050b3"
    },
    "dark": {
      "background": "#0a1628",
      "foreground": "#e6efff",
      "panel": "#12223d",
      "border": "#1f3558",
      "muted": "#7f9bc2",
      "primary": "#509bf5"
    }
  },
  {
    "id": "emerald",
    "name": "翡翠",
    "description": "通透浓郁的宝石绿",
    "light": {
      "background": "#f5fbf8",
      "foreground": "#12332a",
      "panel": "#e9f5ef",
      "border": "#cbe4d9",
      "muted": "#4f7a6b",
      "primary": "#059669"
    },
    "dark": {
      "background": "#061713",
      "foreground": "#d1fae5",
      "panel": "#0b241e",
      "border": "#17453a",
      "muted": "#6ea99a",
      "primary": "#34d399"
    }
  },
  {
    "id": "amethyst",
    "name": "紫水晶",
    "description": "神秘高贵的紫色调",
    "light": {
      "background": "#faf8ff",
      "foreground": "#2e1f4a",
      "panel": "#f1ecfb",
      "border": "#ddd2f2",
      "muted": "#7a6a94",
      "primary": "#7c3aed"
    },
    "dark": {
      "background": "#140f22",
      "foreground": "#ece4ff",
      "panel": "#1c1431",
      "border": "#352657",
      "muted": "#9b8db8",
      "primary": "#a78bfa"
    }
  },
  {
    "id": "midnight",
    "name": "午夜蓝",
    "description": "安静深邃的夜间专注",
    "light": {
      "background": "#f5f7fb",
      "foreground": "#1e293b",
      "panel": "#e9eef6",
      "border": "#d3dde9",
      "muted": "#64748b",
      "primary": "#2563eb"
    },
    "dark": {
      "background": "#0b1220",
      "foreground": "#dbe6f4",
      "panel": "#101b2f",
      "border": "#1e304d",
      "muted": "#7d93b2",
      "primary": "#60a5fa"
    }
  },
  {
    "id": "coffee",
    "name": "咖啡",
    "description": "深烘焙咖啡的醇厚色调",
    "light": {
      "background": "#fdf8f3",
      "foreground": "#3b2a1e",
      "panel": "#f5ede4",
      "border": "#e4d6c6",
      "muted": "#8a7563",
      "primary": "#8b5e3c"
    },
    "dark": {
      "background": "#1b120c",
      "foreground": "#eee2d7",
      "panel": "#241810",
      "border": "#3b2a1d",
      "muted": "#a68c78",
      "primary": "#c08552"
    }
  },
  {
    "id": "latte",
    "name": "拿铁",
    "description": "奶泡与焦糖的柔和渐变",
    "light": {
      "background": "#fffbf5",
      "foreground": "#40342a",
      "panel": "#f8efe4",
      "border": "#eadccb",
      "muted": "#8c7a67",
      "primary": "#b07040"
    },
    "dark": {
      "background": "#1e1813",
      "foreground": "#f3e8dc",
      "panel": "#281f18",
      "border": "#44362a",
      "muted": "#b09c88",
      "primary": "#d9a066"
    }
  },
  {
    "id": "matcha",
    "name": "抹茶",
    "description": "清新回甘的日式茶绿",
    "light": {
      "background": "#f9fcf5",
      "foreground": "#28351f",
      "panel": "#eff5e8",
      "border": "#d7e5c8",
      "muted": "#6d8060",
      "primary": "#4d7c0f"
    },
    "dark": {
      "background": "#121a0e",
      "foreground": "#e5f2d8",
      "panel": "#182412",
      "border": "#2e4224",
      "muted": "#9bb285",
      "primary": "#84cc16"
    }
  },
  {
    "id": "lavender",
    "name": "薰衣草",
    "description": "轻柔舒缓的香草紫",
    "light": {
      "background": "#faf8ff",
      "foreground": "#312e4f",
      "panel": "#f2effc",
      "border": "#dfdaf5",
      "muted": "#7c789b",
      "primary": "#7c6ee6"
    },
    "dark": {
      "background": "#161326",
      "foreground": "#e9e5ff",
      "panel": "#1e1a33",
      "border": "#3a335c",
      "muted": "#a9a3c9",
      "primary": "#a78bfa"
    }
  },
  {
    "id": "mint",
    "name": "薄荷",
    "description": "清凉通透的薄荷绿",
    "light": {
      "background": "#f4fcf9",
      "foreground": "#183a33",
      "panel": "#e6f6f1",
      "border": "#c5e8dd",
      "muted": "#548577",
      "primary": "#0d9488"
    },
    "dark": {
      "background": "#071a17",
      "foreground": "#d6f5ec",
      "panel": "#0c2622",
      "border": "#1a463f",
      "muted": "#76aa9e",
      "primary": "#2dd4bf"
    }
  },
  {
    "id": "peach",
    "name": "蜜桃",
    "description": "甜美温暖的蜜桃橙粉",
    "light": {
      "background": "#fff9f5",
      "foreground": "#402a21",
      "panel": "#fff0e6",
      "border": "#f6dcc9",
      "muted": "#a07a67",
      "primary": "#e07a4f"
    },
    "dark": {
      "background": "#1f1510",
      "foreground": "#fbe9dd",
      "panel": "#2a1c15",
      "border": "#4a3024",
      "muted": "#c09b87",
      "primary": "#fb923c"
    }
  },
  {
    "id": "coral",
    "name": "珊瑚",
    "description": "明快活泼的珊瑚红",
    "light": {
      "background": "#fff8f7",
      "foreground": "#472725",
      "panel": "#ffece9",
      "border": "#f8d4cf",
      "muted": "#a9716a",
      "primary": "#e05a47"
    },
    "dark": {
      "background": "#21100f",
      "foreground": "#ffe7e2",
      "panel": "#2c1614",
      "border": "#4c2723",
      "muted": "#c58b84",
      "primary": "#fb7185"
    }
  },
  {
    "id": "sky",
    "name": "晴空",
    "description": "晴朗天空般的清亮蓝",
    "light": {
      "background": "#f7fbff",
      "foreground": "#15324a",
      "panel": "#eaf4fd",
      "border": "#cbe2f5",
      "muted": "#5c85a3",
      "primary": "#0284c7"
    },
    "dark": {
      "background": "#07131e",
      "foreground": "#e0f2fe",
      "panel": "#0e1f2e",
      "border": "#1b3a52",
      "muted": "#7da5c0",
      "primary": "#38bdf8"
    }
  },
  {
    "id": "ice",
    "name": "冰川",
    "description": "冷冽干净的冰蓝色",
    "light": {
      "background": "#f8fbff",
      "foreground": "#1e3347",
      "panel": "#edf5fc",
      "border": "#d3e3f0",
      "muted": "#67859c",
      "primary": "#2f7fa8"
    },
    "dark": {
      "background": "#0a1722",
      "foreground": "#dff2ff",
      "panel": "#102334",
      "border": "#1e4058",
      "muted": "#7aa2bd",
      "primary": "#67e8f9"
    }
  },
  {
    "id": "wisteria",
    "name": "紫藤",
    "description": "淡雅绵长的紫藤花色",
    "light": {
      "background": "#faf7ff",
      "foreground": "#342655",
      "panel": "#efe7fa",
      "border": "#ddcff0",
      "muted": "#7d6d99",
      "primary": "#8e44ad"
    },
    "dark": {
      "background": "#171123",
      "foreground": "#ece0ff",
      "panel": "#201732",
      "border": "#3c2a58",
      "muted": "#a797c0",
      "primary": "#c084fc"
    }
  },
  {
    "id": "autumn",
    "name": "秋枫",
    "description": "层林尽染的暖橙秋色",
    "light": {
      "background": "#fffaf3",
      "foreground": "#432b1c",
      "panel": "#fbefe0",
      "border": "#f0d7b8",
      "muted": "#9c7b5c",
      "primary": "#c2410c"
    },
    "dark": {
      "background": "#1d130b",
      "foreground": "#f6e6d2",
      "panel": "#291b10",
      "border": "#49301e",
      "muted": "#b39475",
      "primary": "#f59e0b"
    }
  },
  {
    "id": "winter",
    "name": "冬日",
    "description": "素净清冷的雪后蓝白",
    "light": {
      "background": "#f7faff",
      "foreground": "#1f3042",
      "panel": "#eaf2fa",
      "border": "#d1dfee",
      "muted": "#6a8198",
      "primary": "#3b82f6"
    },
    "dark": {
      "background": "#0c1624",
      "foreground": "#dbeafe",
      "panel": "#122033",
      "border": "#203654",
      "muted": "#7f97b5",
      "primary": "#93c5fd"
    }
  },
  {
    "id": "vintage",
    "name": "复古报纸",
    "description": "泛黄旧报纸的怀旧氛围",
    "light": {
      "background": "#f6ecd9",
      "foreground": "#3b2f21",
      "panel": "#ede0c7",
      "border": "#d9c6a3",
      "muted": "#7f6c53",
      "primary": "#9a6b2f"
    },
    "dark": {
      "background": "#1f1912",
      "foreground": "#eadcbf",
      "panel": "#2a2218",
      "border": "#4a3b28",
      "muted": "#a8957a",
      "primary": "#c9a35a"
    }
  },
  {
    "id": "cyberpunk",
    "name": "赛博朋克",
    "description": "霓虹青与洋红的未来感",
    "light": {
      "background": "#f7f5ff",
      "foreground": "#15122b",
      "panel": "#ece9ff",
      "border": "#d3ccfa",
      "muted": "#6a64a0",
      "primary": "#c026d3"
    },
    "dark": {
      "background": "#0a0717",
      "foreground": "#e6e0ff",
      "panel": "#120d27",
      "border": "#2d2253",
      "muted": "#887fd0",
      "primary": "#00f0ff"
    }
  },
  {
    "id": "vaporwave",
    "name": "蒸汽波",
    "description": "粉紫渐变的复古未来风",
    "light": {
      "background": "#fff5fd",
      "foreground": "#37214b",
      "panel": "#fbe9fb",
      "border": "#ecd0ef",
      "muted": "#956eab",
      "primary": "#d946ef"
    },
    "dark": {
      "background": "#170d24",
      "foreground": "#f5dcff",
      "panel": "#211232",
      "border": "#3d235b",
      "muted": "#b08bc9",
      "primary": "#ff71ce"
    }
  },
  {
    "id": "paper",
    "name": "纸张",
    "description": "素雅护眼的温和纸白色",
    "light": {
      "background": "#fbf8f1",
      "foreground": "#3d372e",
      "panel": "#f3eee3",
      "border": "#e0d7c6",
      "muted": "#817669",
      "primary": "#5b6b5a"
    },
    "dark": {
      "background": "#1f1c17",
      "foreground": "#eae3d5",
      "panel": "#28241d",
      "border": "#443d32",
      "muted": "#a59a88",
      "primary": "#9cb380"
    }
  }
];

  App.themeData = { themes };
})();
