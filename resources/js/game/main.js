import Phaser from "phaser";
import MenuScene from "./scenes/MenuScene";
import GameScene from "./scenes/GameScene";
import BossScene from "./scenes/BossScene";

// Responsive configuration: fullscreen on desktop, compact portrait on mobile
const isMobile =
    typeof navigator !== "undefined" &&
    ("ontouchstart" in window || navigator.maxTouchPoints > 0);

const config = {
    type: Phaser.AUTO,
    width: isMobile ? 480 : window.innerWidth,
    height: isMobile ? 700 : window.innerHeight,
    parent: "game-container",
    scale: {
        mode: isMobile ? Phaser.Scale.FIT : Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    physics: {
        default: "arcade",
        arcade: {
            debug: false,
        },
    },
    scene: [MenuScene, GameScene, BossScene],
};

const game = new Phaser.Game(config);

// If desktop, make parent container take full viewport and keep game resized
if (!isMobile) {
    try {
        document.body.style.margin = "0";
        const container = document.getElementById("game-container");
        if (container) {
            container.style.width = "100vw";
            container.style.height = "100vh";
            container.style.display = "block";
            container.style.overflow = "hidden";
        }
    } catch (e) {
        // ignore if DOM not available (e.g., SSR)
    }

    window.addEventListener("resize", () => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        game.scale.resize(w, h);
    });
}
