import Phaser from "phaser";
import { saveScore } from "../leaderboard";

export default class BossScene extends Phaser.Scene {
    constructor() {
        super("BossScene");
        // touch state
        this.touchFire = false;
        this.touchFirePointer = undefined;
        this.joystick = null;
        // prevent multiple scene transitions when exiting
        this._exiting = false;
        // store any fallback timeouts so we can clear them on shutdown
        this._pendingTimeout = null;
    }

    preload() {
        this.load.image("boss-bg", "/assets/hell.png");
        this.load.image("ship", "/assets/ship.png");
        this.load.image("boss", "/assets/boss1.png");
        this.load.image("bullet", "/assets/bullet.png");
        this.load.image("flash", "/assets/white.png");
    }

    create() {
        // --- BACKGROUND ---
        this.bg = this.add.image(0, 0, "boss-bg").setOrigin(0, 0);
        this.bg.displayWidth = this.scale.width;
        this.bg.displayHeight = this.scale.height;

        // --- PLAYER ---
        const savedHP = this.registry.get("playerHP");
        this.player = this.physics.add.sprite(240, 600, "ship");
        this.player.setCollideWorldBounds(true);
        this.player.maxHp = 100;
        this.player.hp =
            typeof savedHP === "number" ? savedHP : this.player.maxHp;

        this.cursors = this.input.keyboard.createCursorKeys();
        this.space = this.input.keyboard.addKey(
            Phaser.Input.Keyboard.KeyCodes.SPACE,
        );

        this.playerBullets = this.physics.add.group({
            classType: Phaser.Physics.Arcade.Image,
            maxSize: 50,
        });

        // --- PLAYER HEALTH BAR ---
        this.healthBg = this.add
            .rectangle(20, 500, 14, 120, 0x333333)
            .setOrigin(0);
        this.healthBar = this.add
            .rectangle(20, 500, 14, 120, 0x00ff00)
            .setOrigin(0);
        this.updatePlayerHealthBar();

        // --- BOSS ---
        this.bossGroup = this.physics.add.group();

        // Determine number of bosses for this boss stage (increase each boss stage)
        const bossCount = Math.max(1, this.registry.get("bossCycle") || 1);
        this._bossCount = bossCount;
        this.bossAlive = false; // becomes true after entrance
        this.bossShootEnabled = false;

        // create multiple boss instances (spread across top)
        for (let i = 0; i < bossCount; i++) {
            const padding = 60;
            const available = this.scale.width - padding * 2;
            const x = padding + ((i + 0.5) * available) / bossCount;
            const y = -220 - i * 40; // staggered entrance
            const b = this.bossGroup.create(x, y, "boss");
            b.setScale(1.2);
            b.maxHp = 30;
            b.hp = 30;
            b.dirX = i % 2 ? 1 : -1;
            b.dirY = 1;
            b.speedX = Phaser.Math.Between(80, 140);
            b.speedY = Phaser.Math.Between(40, 80);
        }

        // Aura glow pulse for group
        this._bossPulseTween = this.tweens.add({
            targets: this.bossGroup.getChildren(),
            scale: 1.3,
            duration: 600,
            yoyo: true,
            repeat: -1,
            ease: "Sine.easeInOut",
        });

        // --- BOSS HEALTH BAR (aggregate) ---
        this.bossHealthBg = this.add
            .rectangle(120, 20, 240, 12, 0x550000)
            .setOrigin(0);
        this.bossHealthBar = this.add
            .rectangle(120, 20, 240, 12, 0xff0000)
            .setOrigin(0);
        this.updateBossHealthBar();

        // Display persisted player score (if any)
        const savedScore = this.registry.get("playerScore") || 0;
        this.scoreText = this.add
            .text(this.scale.width - 16, 16, `Score: ${savedScore}`, {
                fontSize: "18px",
                color: "#ffffff",
            })
            .setOrigin(1, 0);

        // --- FLASH EFFECT ---
        this.flash = this.add
            .rectangle(240, 360, 500, 800, 0xffffff)
            .setAlpha(0);

        // --- EPIC ENTRANCE ANIMATION ---
        this.startBossEntrance();

        // Movement properties are set per boss instance when created

        // Boss bullets group
        this.bossBullets = this.physics.add.group();

        // enable mobile controls (joystick + fire)
        this.createMobileControls();

        // Win text
        this.winText = this.add
            .text(240, 300, "", {
                fontSize: "48px",
                color: "#00ff00",
            })
            .setOrigin(0.5)
            .setVisible(false);

        // Collisions
        this.physics.add.overlap(
            this.playerBullets,
            this.bossGroup,
            this.onHitBoss,
            null,
            this,
        );

        // ensure cleanup on shutdown (clear pending timeouts, reset timescale)
        this.sys.events.on("shutdown", this._onShutdown, this);
        this.physics.add.overlap(
            this.bossBullets,
            this.player,
            this.onHitPlayer,
            null,
            this,
        );

        this.nextShot = 0;
    }

    // ===============================================================
    // ==================   EPIC ENTRANCE FUNCTION   =================
    // ===============================================================
    startBossEntrance() {
        // Slow motion
        this.time.timeScale = 0.3;

        // Kamera zoom
        this.cameras.main.zoomTo(1.25, 800);

        // Flash saat boss muncul (store handle)
        this._flashTween = this.tweens.add({
            targets: this.flash,
            alpha: { from: 0, to: 1 },
            duration: 120,
            yoyo: true,
        });

        // Boss turun dari atas (store handle) — move all bosses into view
        this._bossEntranceTween = this.tweens.add({
            targets: this.bossGroup.getChildren(),
            y: 150,
            duration: 1200,
            ease: "Back.easeOut",
            onComplete: () => {
                // Kamera shake saat boss ready
                this.cameras.main.shake(300, 0.01);

                // Reset kamera normal
                this.cameras.main.zoomTo(1, 600);

                // Kembali ke normal speed
                this.time.timeScale = 1;

                // Aktifkan boss
                this.bossAlive = true;
                this.bossShootEnabled = true;

                // Mulai serangan boss
                this.startBossShooting();
            },
        });
    }

    startBossShooting() {
        this.bossShootLoop = this.time.addEvent({
            delay: 900,
            loop: true,
            callback: () => {
                if (!this.bossAlive || !this.bossShootEnabled) return;

                // iterate each alive boss and spawn a bullet
                this.bossGroup.getChildren().forEach((boss) => {
                    if (!boss || !boss.active) return;
                    const b = this.bossBullets.get(
                        boss.x,
                        boss.y + 40,
                        "bullet",
                    );
                    if (b) {
                        b.setActive(true).setVisible(true);
                        b.body.enable = true;
                        this.physics.moveToObject(b, this.player, 220);
                        this.time.delayedCall(6000, () => b.destroy());
                    }
                });
            },
        });
    }

    // ===============================================================
    // ======================= GAME LOGIC =============================
    // ===============================================================

    updatePlayerHealthBar() {
        const ratio = Phaser.Math.Clamp(
            this.player.hp / this.player.maxHp,
            0,
            1,
        );
        this.healthBar.height = 120 * ratio;
        this.healthBar.fillColor =
            ratio > 0.6 ? 0x00ff00 : ratio > 0.3 ? 0xffff00 : 0xff0000;
    }

    updateBossHealthBar() {
        // aggregate HP over all bosses
        const bosses = this.bossGroup.getChildren
            ? this.bossGroup.getChildren()
            : [];
        let totalHp = 0,
            totalMax = 0;
        bosses.forEach((b) => {
            totalHp += b && b.hp ? b.hp : 0;
            totalMax += b && b.maxHp ? b.maxHp : 0;
        });
        const ratio =
            totalMax > 0 ? Phaser.Math.Clamp(totalHp / totalMax, 0, 1) : 0;
        this.bossHealthBar.width = 240 * ratio;
    }

    updateControlsVisibility() {
        const v = !!this.controlsVisible;
        if (this.joystickBase) this.joystickBase.setVisible(v);
        if (this.joystickKnob) this.joystickKnob.setVisible(v);
        if (this.fireButton) this.fireButton.setVisible(v);
        if (this.settingsButton) this.settingsButton.setText(v ? "⚙" : "✖");
    }

    createMobileControls() {
        // Only show controls on actual touch devices (not desktop)
        const isTouch =
            this.sys.game.device.input.touch ||
            (typeof navigator !== "undefined" &&
                navigator.maxTouchPoints > 0) ||
            (typeof window !== "undefined" && "ontouchstart" in window);

        // Don't show on desktop even if screen is small
        if (!isTouch) return;

        // generate textures if missing
        if (!this.textures.exists("joystickBase")) {
            const size = 128;
            const g = this.add.graphics();
            g.fillStyle(0x444444, 0.4);
            g.fillCircle(size / 2, size / 2, size / 2);
            g.lineStyle(2, 0xffffff, 0.15);
            g.strokeCircle(size / 2, size / 2, size / 2 - 2);
            g.generateTexture("joystickBase", size, size);
            g.clear();
            g.fillStyle(0xaaaaaa, 0.9);
            g.fillCircle(32, 32, 28);
            g.generateTexture("joystickKnob", 64, 64);
            g.clear();
            g.fillStyle(0xff5a5a, 0.9);
            g.fillCircle(28, 28, 28);
            g.generateTexture("fireButton", 56, 56);
            g.destroy();
        }

        // joystick default placement
        const baseX = 96;
        const baseY = this.scale.height - 96;
        this.joystick = {
            baseX,
            baseY,
            radius: 48,
            pointerId: null,
            axisX: 0,
            axisY: 0,
            active: false,
        };

        this.joystickBase = this.add
            .image(baseX, baseY, "joystickBase")
            .setScrollFactor(0)
            .setDepth(100)
            .setInteractive();
        this.joystickKnob = this.add
            .image(baseX, baseY, "joystickKnob")
            .setScrollFactor(0)
            .setDepth(101)
            .setInteractive();

        // explicit joystick handlers for base + knob
        this.joystickBase.on("pointerdown", (pointer) => {
            if (this.joystick.pointerId === null) {
                this.joystick.pointerId = pointer.id;
                this.joystick.active = true;
                this.joystick.baseX = pointer.x;
                this.joystick.baseY = pointer.y;
                this.joystickBase.setPosition(
                    this.joystick.baseX,
                    this.joystick.baseY,
                );
                this.joystickKnob.setPosition(
                    this.joystick.baseX,
                    this.joystick.baseY,
                );
            }
        });
        this.joystickBase.on("pointerup", (pointer) => {
            if (pointer.id === this.joystick.pointerId) {
                this.joystick.pointerId = null;
                this.joystick.active = false;
                this.joystick.axisX = 0;
                this.joystick.axisY = 0;
                this.tweens.add({
                    targets: this.joystickKnob,
                    x: this.joystick.baseX,
                    y: this.joystick.baseY,
                    duration: 120,
                    ease: "Sine.easeOut",
                });
            }
        });
        this.joystickKnob.on("pointerdown", (pointer) => {
            if (this.joystick.pointerId === null) {
                this.joystick.pointerId = pointer.id;
                this.joystick.active = true;
            }
        });
        this.joystickKnob.on("pointerup", (pointer) => {
            if (pointer.id === this.joystick.pointerId) {
                this.joystick.pointerId = null;
                this.joystick.active = false;
                this.joystick.axisX = 0;
                this.joystick.axisY = 0;
                this.tweens.add({
                    targets: this.joystickKnob,
                    x: this.joystick.baseX,
                    y: this.joystick.baseY,
                    duration: 120,
                    ease: "Sine.easeOut",
                });
            }
        });

        this.fireButton = this.add
            .image(this.scale.width - 72, this.scale.height - 72, "fireButton")
            .setScrollFactor(0)
            .setDepth(100)
            .setInteractive();

        // explicit fire button handlers
        this.fireButton.on("pointerdown", (pointer) => {
            this.touchFire = true;
            this.touchFirePointer = pointer.id;
        });
        this.fireButton.on("pointerup", (pointer) => {
            if (this.touchFirePointer === pointer.id) {
                this.touchFire = false;
                this.touchFirePointer = undefined;
            }
        });
        this.fireButton.on("pointerout", (pointer) => {
            if (this.touchFirePointer === pointer.id) {
                this.touchFire = false;
                this.touchFirePointer = undefined;
            }
        });

        // settings toggle
        this.controlsVisible =
            (typeof localStorage !== "undefined" &&
                localStorage.getItem("controlsVisible") !== "false") ||
            true;
        this.settingsButton = this.add
            .text(this.scale.width - 16, 16, "⚙", {
                fontSize: "22px",
                color: "#ffffff",
            })
            .setOrigin(1, 0)
            .setScrollFactor(0)
            .setDepth(200)
            .setInteractive();

        this.settingsButton.on("pointerdown", () => {
            this.controlsVisible = !this.controlsVisible;
            if (typeof localStorage !== "undefined")
                localStorage.setItem("controlsVisible", this.controlsVisible);
            this.updateControlsVisibility();
        });

        this.updateControlsVisibility();

        // pointer handlers
        this.input.on("pointerdown", (pointer) => {
            if (this.controlsVisible && pointer.x > this.scale.width * 0.6) {
                this.touchFire = true;
                this.touchFirePointer = pointer.id;
                return;
            }

            if (this.controlsVisible && pointer.x <= this.scale.width * 0.6) {
                if (this.joystick.pointerId === null) {
                    this.joystick.pointerId = pointer.id;
                    this.joystick.active = true;
                    this.joystick.baseX = pointer.x;
                    this.joystick.baseY = pointer.y;
                    this.joystickBase.setPosition(
                        this.joystick.baseX,
                        this.joystick.baseY,
                    );
                    this.joystickKnob.setPosition(
                        this.joystick.baseX,
                        this.joystick.baseY,
                    );
                }
            }
        });

        this.input.on("pointerup", (pointer) => {
            if (
                this.touchFirePointer !== undefined &&
                pointer.id === this.touchFirePointer
            ) {
                this.touchFire = false;
                this.touchFirePointer = undefined;
                return;
            }

            if (pointer.id === this.joystick.pointerId) {
                this.joystick.pointerId = null;
                this.joystick.axisX = 0;
                this.joystick.axisY = 0;
                this.joystick.active = false;
                this.tweens.add({
                    targets: this.joystickKnob,
                    x: this.joystick.baseX,
                    y: this.joystick.baseY,
                    duration: 120,
                    ease: "Sine.easeOut",
                });
            }
        });

        this.input.on("pointermove", (pointer) => {
            if (pointer.id !== this.joystick.pointerId) return;

            const dx = pointer.x - this.joystick.baseX;
            const dy = pointer.y - this.joystick.baseY;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const max = this.joystick.radius;
            const angle = Math.atan2(dy, dx);
            const clamped = Math.min(dist, max);
            const nx = Math.cos(angle) * clamped;
            const ny = Math.sin(angle) * clamped;

            this.joystickKnob.setPosition(
                this.joystick.baseX + nx,
                this.joystick.baseY + ny,
            );

            this.joystick.axisX = nx / max;
            this.joystick.axisY = ny / max;
        });
    }

    onHitBoss(bullet, bossSprite) {
        if (!bullet.active || !bossSprite.active || !this.bossAlive) return;

        bullet.destroy();
        bossSprite.hp -= 1;

        this.updateBossHealthBar();

        bossSprite.setTint(0xff5555);
        this.time.delayedCall(150, () => bossSprite.clearTint());

        // disable this boss if dead
        if (bossSprite.hp <= 0) {
            bossSprite.disableBody(true, false).setVisible(false);
            // check if any bosses remain
            const remaining = this.bossGroup.countActive(true);
            if (!remaining || remaining === 0) this._onAllBossesKilled();
        }
    }

    killBoss(bossSprite) {
        // kept for compatibility - delegate to aggregated handler
        this._onAllBossesKilled();
    }

    _onAllBossesKilled() {
        if (this._exiting) return;
        this._exiting = true;

        console.debug("BossScene: all bosses killed -> handling win flow");

        this.bossAlive = false;
        this.bossShootEnabled = false;

        if (this.bossShootLoop) this.bossShootLoop.remove(false);
        if (this.bossBullets) this.bossBullets.clear(true, true);

        // hide all bosses
        try {
            const kids = this.bossGroup.getChildren
                ? this.bossGroup.getChildren()
                : [];
            kids.forEach((b) => {
                try {
                    b.disableBody(true, false).setVisible(false);
                } catch (e) {}
            });
        } catch (e) {}

        this.winText.setText("YOU WIN!");
        this.winText.setVisible(true);

        // save final score to leaderboard and prepare to resume next stage
        try {
            const playerName =
                this.registry.get("playerName") ||
                (typeof localStorage !== "undefined" &&
                    localStorage.getItem("space_game_playerName")) ||
                "Player";
            const score = this.registry.get("playerScore") || 0;
            saveScore(playerName, score);

            // prepare to resume to next level after boss
            try {
                const fromLevel =
                    this.registry.get("fromLevel") ||
                    (this.registry.get("bossCycle") || 1) * 5;
                const nextLevel =
                    typeof fromLevel === "number"
                        ? fromLevel + 1
                        : (this.registry.get("bossCycle") || 1) * 5 + 1;
                this.registry.set("resumeNextLevel", nextLevel);
                this.registry.set("playerHP", this.player.hp);
                this.registry.set("playerScore", score);
            } catch (err) {}
        } catch (e) {}

        // Ensure any slow-motion/tweens won't block delayed calls
        try {
            this._cleanupBeforeExit();
        } catch (e) {}

        this.cameras.main.shake(500, 0.01);

        // After short delay, return to GameScene to continue stages
        try {
            if (typeof window !== "undefined" && window.setTimeout) {
                this._pendingTimeout = window.setTimeout(() => {
                    try {
                        this._cleanupBeforeExit();
                    } catch (e) {}
                    this._pendingTimeout = null;
                    console.debug(
                        "BossScene: resuming GameScene after boss win, nextLevel",
                        this.registry.get("resumeNextLevel"),
                    );
                    this.scene.start("GameScene");
                }, 1000);
            } else {
                this.time.delayedCall(1000, () => {
                    try {
                        this._cleanupBeforeExit();
                    } catch (e) {}
                    console.debug(
                        "BossScene: resuming GameScene after boss win, nextLevel",
                        this.registry.get("resumeNextLevel"),
                    );
                    this.scene.start("GameScene");
                });
            }
        } catch (e) {
            try {
                this._cleanupBeforeExit();
            } catch (err) {}
            console.debug(
                "BossScene: resuming GameScene after boss win immediate",
            );
            this.scene.start("GameScene");
        }
    }

    onHitPlayer(player, bullet) {
        console.debug(
            "BossScene: onHitPlayer called, playerHP",
            this.player ? this.player.hp : "n/a",
        );
        if (this._exiting) return; // already in exit flow
        bullet.destroy();
        // boss damage doubled
        this.player.hp -= 2;
        this.updatePlayerHealthBar();

        if (this.player.hp <= 0) {
            this._exiting = true;

            // save final score to leaderboard on defeat as well
            try {
                const playerName =
                    this.registry.get("playerName") ||
                    (typeof localStorage !== "undefined" &&
                        localStorage.getItem("space_game_playerName")) ||
                    "Player";
                const score = this.registry.get("playerScore") || 0;
                saveScore(playerName, score);

                // persist last result so MenuScene can show a notification
                try {
                    this.registry.set("lastResult", "defeat");
                    this.registry.set("lastScore", score);
                } catch (err) {}
            } catch (e) {}

            // Reset timescale and stop loops so transition isn't blocked
            try {
                this._cleanupBeforeExit();
            } catch (e) {}

            console.debug("BossScene: transitioning to MenuScene (defeat)");
            this.scene.start("MenuScene");
        }
    }

    shoot() {
        if (this.time.now < this.nextShot) return;
        this.nextShot = this.time.now + 250;

        const b = this.playerBullets.get(
            this.player.x,
            this.player.y - 20,
            "bullet",
        );
        if (b) {
            b.setActive(true).setVisible(true);
            b.body.enable = true;
            b.setVelocityY(-350);
            this.time.delayedCall(4000, () => b.destroy());
        }
    }

    update(time, delta) {
        // responsive background sizing
        if (this.bg) {
            this.bg.displayWidth = this.scale.width;
            this.bg.displayHeight = this.scale.height;
        }

        const speed = 240;
        let vx = 0,
            vy = 0;

        if (this.cursors.left.isDown) vx = -speed;
        else if (this.cursors.right.isDown) vx = speed;

        if (this.cursors.up.isDown) vy = -speed;
        else if (this.cursors.down.isDown) vy = speed;

        // joystick controls (mobile)
        if (this.joystick) {
            if (this.joystick.active) {
                vx = this.joystick.axisX * speed;
                vy = this.joystick.axisY * speed;
            } else if (this.controlsVisible) {
                // default idle placement
                const baseX = 96;
                const baseY = this.scale.height - 96;
                this.joystick.baseX = baseX;
                this.joystick.baseY = baseY;
                if (this.joystickBase)
                    this.joystickBase.setPosition(baseX, baseY);
                if (this.joystickKnob)
                    this.joystickKnob.setPosition(baseX, baseY);
            }
        }

        this.player.setVelocity(vx, vy);

        if (this.space.isDown) this.shoot();
        if (this.touchFire) this.shoot();

        // reposition fire/settings buttons responsively
        if (this.fireButton)
            this.fireButton.setPosition(
                this.scale.width - 72,
                this.scale.height - 72,
            );
        if (this.settingsButton)
            this.settingsButton.setPosition(this.scale.width - 16, 16);

        // Boss movement after entrance - iterate all bosses
        if (this.bossAlive) {
            this.bossGroup.children.iterate((b) => {
                if (!b || !b.active) return;
                b.x += b.speedX * b.dirX * (delta / 1000);
                b.y += b.speedY * b.dirY * (delta / 1000);

                if (b.x <= 60) b.dirX = 1;
                if (b.x >= this.scale.width - 60) b.dirX = -1;
                if (b.y <= 80) b.dirY = 1;
                if (b.y >= 220) b.dirY = -1;
            });
        }
    }

    _cleanupBeforeExit() {
        // centralize all cleanup that should happen before transitioning scenes
        try {
            console.debug("BossScene: cleanup before exit");

            // stop gameplay-related loops and timers
            if (this.bossShootLoop) {
                try {
                    this.bossShootLoop.remove(false);
                } catch (e) {}
                this.bossShootLoop = null;
            }

            if (this._pendingTimeout) {
                try {
                    if (typeof window !== "undefined" && window.clearTimeout)
                        window.clearTimeout(this._pendingTimeout);
                } catch (e) {}
                this._pendingTimeout = null;
            }

            // stop tweens we created explicitly
            try {
                if (this._bossPulseTween) this._bossPulseTween.stop();
                if (this._flashTween) this._flashTween.stop();
                if (this._bossEntranceTween) this._bossEntranceTween.stop();
                this.tweens.killAll();
            } catch (e) {}

            // clear bullets
            try {
                if (this.bossBullets) this.bossBullets.clear(true, true);
                if (this.playerBullets) this.playerBullets.clear(true, true);
            } catch (e) {}

            // reset timescale
            try {
                this.time.timeScale = 1;
            } catch (e) {}

            // stop sounds
            try {
                if (this.sound) this.sound.stopAll();
            } catch (e) {}

            // disable input to avoid further pointer events during transition
            try {
                if (this.input) {
                    this.input.enabled = false;
                    this.input.removeAllListeners();
                }
            } catch (e) {}

            // pause physics world to avoid stray collisions
            try {
                if (
                    this.physics &&
                    this.physics.world &&
                    this.physics.world.isPaused !== undefined
                ) {
                    this.physics.world.pause();
                }
            } catch (e) {}
        } catch (e) {
            // ignore errors in cleanup
            console.warn("BossScene: cleanup error", e);
        }
    }

    _onShutdown() {
        // clear fallback timeout if any
        try {
            if (this._pendingTimeout) {
                if (typeof window !== "undefined" && window.clearTimeout)
                    window.clearTimeout(this._pendingTimeout);
                this._pendingTimeout = null;
            }
        } catch (e) {}

        // Reset state
        this._exiting = false;
        try {
            this.time.timeScale = 1;
            if (this.bossShootLoop) this.bossShootLoop.remove(false);
            if (this.bossBullets) this.bossBullets.clear(true, true);
            this.tweens.killAll();
            // ensure physics resumed
            try {
                if (
                    this.physics &&
                    this.physics.world &&
                    this.physics.world.isPaused
                ) {
                    this.physics.world.resume();
                }
            } catch (e) {}
        } catch (e) {}
    }
}
