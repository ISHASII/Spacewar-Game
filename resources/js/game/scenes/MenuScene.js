import Phaser from "phaser";
import {
    getLeaderboard,
    clearLeaderboard,
    setPlayerName,
} from "../leaderboard";

export default class MenuScene extends Phaser.Scene {
    constructor() {
        super("MenuScene");
        this.leaderboardGroup = null;
    }

    preload() {
        this.load.audio("bgm", "/assets/bgm.mp3");
        this.load.image("menu-bg", "/assets/space-bg.png");
    }

    create() {
        // Background
        const bg = this.add.image(0, 0, "menu-bg").setOrigin(0, 0);
        bg.displayWidth = this.scale.width;
        bg.displayHeight = this.scale.height;

        // Title
        this.title = this.add
            .text(this.scale.width / 2, 180, "SPACE GAME", {
                fontFamily: "Orbitron",
                fontSize: "58px",
                fontStyle: "bold",
                color: "#54f0ff",
                shadow: {
                    color: "#00eaff",
                    blur: 25,
                    fill: true,
                },
            })
            .setOrigin(0.5);

        // Floating animation
        this.tweens.add({
            targets: this.title,
            y: 170,
            duration: 1300,
            yoyo: true,
            repeat: -1,
            ease: "Sine.easeInOut",
        });

        // === START TEXT BUTTON (POLISHED & CLEAN) ===
        const startText = this.add
            .text(this.scale.width / 2, 360, "START GAME", {
                fontFamily: "Orbitron",
                fontSize: "32px",
                color: "#ffffff",
            })
            .setOrigin(0.5)
            .setInteractive();

        // No background at all
        startText.setPadding(0);
        startText.setStyle({ backgroundColor: null });

        // Hover glow (text only)
        startText.on("pointerover", () => {
            startText.setColor("#00eaff");
            startText.setScale(1.08);
        });

        startText.on("pointerout", () => {
            startText.setColor("#ffffff");
            startText.setScale(1);
        });

        // Click → Prompt for player name then go to Game
        startText.on("pointerdown", () => {
            // default name if exists
            let defaultName = "";
            try {
                defaultName =
                    localStorage.getItem("space_game_playerName") || "";
            } catch (e) {}

            let name = window.prompt(
                "Enter your name for leaderboard:",
                defaultName
            );
            if (!name || name.trim() === "") name = "Player";
            setPlayerName(name);
            this.registry.set("playerName", name);

            this.sound.play("bgm", { loop: true, volume: 0.5 });
            this.scene.start("GameScene");
        });

        // version text
        this.add
            .text(
                this.scale.width - 16,
                this.scale.height - 14,
                "version 1.0.1",
                {
                    fontSize: "14px",
                    color: "#ccc",
                }
            )
            .setOrigin(1);

        // Render leaderboard
        this.renderLeaderboard();

        // Re-render leaderboard when scene is woken (return from BossScene)
        this.events.on("wake", () => {
            this.renderLeaderboard();
            this._maybeShowLastScore();
        });

        // show a last-score notification if we came from game/boss
        this._maybeShowLastScore();
    }

    renderLeaderboard() {
        if (this.leaderboardGroup) {
            try {
                // prefer built-in clear when available
                if (typeof this.leaderboardGroup.clear === "function") {
                    this.leaderboardGroup.clear(true, true);
                } else if (
                    typeof this.leaderboardGroup.getChildren === "function"
                ) {
                    const kids = this.leaderboardGroup.getChildren();
                    kids.forEach((c) => {
                        try {
                            if (c && typeof c.destroy === "function")
                                c.destroy();
                        } catch (err) {}
                    });
                }
            } catch (err) {
                console.warn("MenuScene: leaderboardGroup.clear failed", err);
                // best-effort manual destroy
                try {
                    const kids = this.leaderboardGroup.getChildren
                        ? this.leaderboardGroup.getChildren()
                        : [];
                    kids.forEach((c) => {
                        try {
                            if (c && typeof c.destroy === "function")
                                c.destroy();
                        } catch (e) {}
                    });
                } catch (e) {}
            }
        }
        this.leaderboardGroup = this.add.group();

        const data = getLeaderboard();
        if (!data || data.length === 0) {
            const noText = this.add
                .text(
                    this.scale.width / 2,
                    440,
                    "No leaderboard entries yet.",
                    {
                        fontSize: "18px",
                        color: "#ddd",
                    }
                )
                .setOrigin(0.5);
            this.leaderboardGroup.add(noText);
            return;
        }

        const title = this.add
            .text(this.scale.width / 2, 400, "LEADERBOARD", {
                fontSize: "20px",
                color: "#ffd700",
            })
            .setOrigin(0.5);
        this.leaderboardGroup.add(title);

        const max = Math.min(5, data.length);
        for (let i = 0; i < max; i++) {
            const e = data[i];
            const txt = this.add
                .text(
                    this.scale.width / 2,
                    430 + i * 22,
                    `${i + 1}. ${e.name} — ${e.score}`,
                    {
                        fontSize: "16px",
                        color: "#fff",
                    }
                )
                .setOrigin(0.5);
            this.leaderboardGroup.add(txt);
        }
    }

    _maybeShowLastScore() {
        // check registry for last result set by BossScene
        try {
            const res = this.registry.get("lastResult");
            const score =
                this.registry.get("lastScore") ||
                this.registry.get("playerScore") ||
                0;
            if (!res) return;

            // remove it so we don't show repeatedly
            try {
                this.registry.set("lastResult", null);
                this.registry.set("lastScore", null);
            } catch (e) {}

            const msg =
                res === "win"
                    ? `YOU WIN! Score: ${score}`
                    : `YOU DIED! Score: ${score}`;

            // show a temporary notification in the menu
            if (this._lastScoreText) {
                try {
                    this._lastScoreText.destroy();
                } catch (e) {}
                this._lastScoreText = null;
            }

            this._lastScoreText = this.add
                .text(this.scale.width / 2, 250, msg, {
                    fontSize: "28px",
                    color: res === "win" ? "#00ff00" : "#ff6666",
                    fontStyle: "bold",
                })
                .setOrigin(0.5)
                .setAlpha(0);

            this.tweens.add({
                targets: this._lastScoreText,
                alpha: { from: 0, to: 1 },
                y: "+=10",
                duration: 300,
                ease: "Power2",
                yoyo: false,
                onComplete: () => {
                    // fade out after a short display
                    this.time.delayedCall(1800, () => {
                        try {
                            this.tweens.add({
                                targets: this._lastScoreText,
                                alpha: { from: 1, to: 0 },
                                duration: 300,
                                onComplete: () => {
                                    try {
                                        this._lastScoreText.destroy();
                                    } catch (e) {}
                                    this._lastScoreText = null;
                                },
                            });
                        } catch (e) {}
                    });
                },
            });
        } catch (e) {
            console.warn("MenuScene: _maybeShowLastScore error", e);
        }
    }
}
