import Phaser from "phaser";
import { saveScore } from "../leaderboard";

export default class GameScene extends Phaser.Scene {
    constructor() {
        super("GameScene");

        // Level system: continuous stages, boss every 5 stages
        this.level = 1;

        this.playerHealth = 100;

        // Score & touch flags
        this.score = 0;
        this.touchLeft = false;
        this.touchRight = false;
        this.touchFire = false;
    }

    preload() {
        // === LOAD BACKGROUND ===
        this.load.image("bgDesert", "/assets/desert.png");

        this.load.image("ship", "/assets/ship.png");
        this.load.image("enemy", "/assets/enemy.png");
        this.load.image("bullet", "/assets/bullet.png");
    }

    create() {
        // === BACKGROUND ===
        this.bg = this.add
            .image(this.scale.width / 2, this.scale.height / 2, "bgDesert")
            .setDisplaySize(this.scale.width, this.scale.height);

        this.bg.setDepth(-10); // selalu di belakang semua

        // PLAYER
        const savedHP = this.registry.get("playerHP");
        this.player = this.physics.add.sprite(400, 500, "ship");
        this.player.setCollideWorldBounds(true);
        this.player.hp = typeof savedHP === "number" ? savedHP : 100;

        // === HEALTH BAR ===
        this.healthBarBg = this.add
            .rectangle(20, 20, 200, 10, 0x333333)
            .setOrigin(0, 0);

        this.healthBar = this.add
            .rectangle(20, 20, 200, 10, 0x00ff00)
            .setOrigin(0, 0);

        this.drawHealthBar();

        // Score display (restore persisted score if any)
        this.score = this.registry.get("playerScore") || this.score;
        this.scoreText = this.add
            .text(16, 40, `Score: ${this.score}`, {
                fontSize: "18px",
                color: "#ffffff",
            })
            .setOrigin(0, 0);

        // GROUPS
        this.playerBullets = this.physics.add.group({
            defaultKey: "bullet",
            maxSize: 50,
        });

        this.enemyBullets = this.physics.add.group({
            defaultKey: "bullet",
            maxSize: 200,
        });

        this.enemies = this.physics.add.group();

        // INPUT
        this.cursors = this.input.keyboard.createCursorKeys();
        this.space = this.input.keyboard.addKey(
            Phaser.Input.Keyboard.KeyCodes.SPACE
        );

        this.input.on("pointerdown", () => {
            this.attemptFire(this.time.now);
        });

        this.lastShot = 0;
        this.shotCooldown = 250;

        // Enable mobile/touch controls if applicable
        this.createMobileControls();

        // Spawn enemies for current stage (respect resumeNextLevel if provided)
        const resume = this.registry.get("resumeNextLevel");
        if (typeof resume === "number") {
            this.level = resume;
            try {
                this.registry.set("resumeNextLevel", null);
            } catch (e) {}
        }
        this.spawnEnemiesByLevel();

        // COLLISION
        this.physics.add.overlap(
            this.playerBullets,
            this.enemies,
            this.hitEnemy,
            null,
            this
        );

        this.physics.add.overlap(
            this.enemyBullets,
            this.player,
            this.hitPlayer,
            null,
            this
        );

        // ENEMY SHOOT
        this.enemyShootTimer = this.time.addEvent({
            delay: 900,
            loop: true,
            callback: () => {
                this.enemies.children.iterate((enemy) => {
                    if (!enemy || !enemy.active) return;

                    const eb = this.enemyBullets.create(
                        enemy.x,
                        enemy.y + 10,
                        "bullet"
                    );

                    if (eb) {
                        this.physics.moveToObject(eb, this.player, 220);
                        this.time.delayedCall(5000, () => {
                            if (eb && eb.active) eb.destroy();
                        });
                    }
                });
            },
        });
    }

    drawHealthBar() {
        const barWidth = 200;
        const ratio = this.player.hp / 100;
        this.healthBar.width = barWidth * ratio;

        if (ratio >= 0.6) this.healthBar.fillColor = 0x00ff00;
        else if (ratio >= 0.3) this.healthBar.fillColor = 0xffff00;
        else this.healthBar.fillColor = 0xff0000;
    }

    // ❗ Level SISTEM DIHAPUS → hanya spawn 1 kali
    spawnEnemiesByLevel() {
        this.enemies.clear(true, true);

        // show stage indicator
        if (this.stageText) this.stageText.destroy();
        this.stageText = this.add
            .text(this.scale.width / 2, 120, `STAGE ${this.level}`, {
                fontSize: "28px",
                color: "#ffffff",
            })
            .setOrigin(0.5);
        this.tweens.add({
            targets: this.stageText,
            alpha: { from: 1, to: 0 },
            duration: 1000,
            delay: 800,
            onComplete: () => this.stageText.destroy(),
        });

        const jumlah = 4 + this.level; // jumlah musuh bertambah tiap stage (5..9)
        const minX = 80;
        const maxX = Math.max(minX + 10, this.scale.width - 80);
        const minY = 60;
        const maxY = Math.min(
            180,
            Math.max(minY + 10, this.scale.height - 120)
        );

        for (let i = 0; i < jumlah; i++) {
            const x = Phaser.Math.Between(minX, maxX);
            const y = Phaser.Math.Between(minY, maxY);
            this.spawnEnemy(x, y);
        }
    }

    spawnEnemy(x, y) {
        const enemy = this.enemies.create(x, y, "enemy");
        enemy.hp = 3; // hp tetap
        enemy.speedX = Phaser.Math.Between(60, 160);
        enemy.speedY = Phaser.Math.Between(20, 60);
        enemy.directionX = Phaser.Math.Between(0, 1) ? 1 : -1;
        enemy.directionY = Phaser.Math.Between(0, 1) ? 1 : -1;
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

        // Load or generate simple textures for joystick base, knob and fire button
        // base (big circle)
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

        // joystick container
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
                    this.joystick.baseY
                );
                this.joystickKnob.setPosition(
                    this.joystick.baseX,
                    this.joystick.baseY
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

        // knob move handler (in case pointermove isn't captured globally)
        this.joystickKnob.on("pointermove", (pointer) => {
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
                this.joystick.baseY + ny
            );
            this.joystick.axisX = nx / max;
            this.joystick.axisY = ny / max;
        });

        // fire button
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

        // settings toggle (top right)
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
            // if pointer on right side and controls visible -> fire
            if (this.controlsVisible && pointer.x > this.scale.width * 0.6) {
                this.touchFire = true;
                this.touchFirePointer = pointer.id;
                return;
            }

            // left side -> start joystick
            if (this.controlsVisible && pointer.x <= this.scale.width * 0.6) {
                if (this.joystick.pointerId === null) {
                    this.joystick.pointerId = pointer.id;
                    this.joystick.active = true;
                    // set base to pointer start location (allow dynamic placement)
                    this.joystick.baseX = pointer.x;
                    this.joystick.baseY = pointer.y;
                    this.joystickBase.setPosition(
                        this.joystick.baseX,
                        this.joystick.baseY
                    );
                    this.joystickKnob.setPosition(
                        this.joystick.baseX,
                        this.joystick.baseY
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
                // reset joystick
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
                this.joystick.baseY + ny
            );

            // normalized axis (-1..1)
            this.joystick.axisX = nx / max;
            this.joystick.axisY = ny / max;
        });
    }

    attemptFire(time) {
        if (time < this.lastShot + this.shotCooldown) return false;
        this.lastShot = time;

        let bullet = this.playerBullets.get(this.player.x, this.player.y - 20);

        if (!bullet) {
            bullet = this.physics.add.image(
                this.player.x,
                this.player.y - 20,
                "bullet"
            );
        } else {
            bullet.setActive(true).setVisible(true);
            bullet.body.enable = true;
            bullet.x = this.player.x;
            bullet.y = this.player.y - 20;
        }

        bullet.setVelocityY(-400);

        this.time.delayedCall(4000, () => {
            if (bullet && bullet.active) bullet.destroy();
        });

        return true;
    }

    hitEnemy(bullet, enemy) {
        if (bullet && bullet.active) bullet.destroy();
        if (!enemy || !enemy.active) return;

        enemy.hp -= 1;

        if (enemy.hp <= 0) {
            enemy.destroy();

            // increase score
            this.score += 100;
            if (this.scoreText) this.scoreText.setText(`Score: ${this.score}`);

            // update leaderboard for current player
            try {
                const playerName =
                    this.registry.get("playerName") ||
                    (typeof localStorage !== "undefined" &&
                        localStorage.getItem("space_game_playerName")) ||
                    "Player";
                saveScore(playerName, this.score);
                this.registry.set("playerScore", this.score);
            } catch (e) {}

            if (this.enemies.countActive(true) === 0) {
                // if current stage is a multiple of 5 -> boss stage
                if (this.level % 5 === 0) {
                    // persist player HP and score and the stage we came from
                    this.registry.set("playerHP", this.player.hp);
                    this.registry.set("playerScore", this.score);
                    this.registry.set("fromLevel", this.level);
                    this.registry.set(
                        "bossCycle",
                        Math.max(1, Math.floor(this.level / 5))
                    );
                    this.scene.start("BossScene");
                } else {
                    // advance to next stage
                    this.level++;
                    // small delay for feedback before next stage
                    this.time.delayedCall(600, () => {
                        this.spawnEnemiesByLevel();
                    });
                }
            }
        }
    }

    hitPlayer(player, bullet) {
        if (bullet && bullet.active) bullet.destroy();

        this.player.hp -= 1;
        this.drawHealthBar();

        if (this.player.hp <= 0) {
            // save score and indicate defeat for menu notification
            try {
                const playerName =
                    this.registry.get("playerName") ||
                    (typeof localStorage !== "undefined" &&
                        localStorage.getItem("space_game_playerName")) ||
                    "Player";
                saveScore(playerName, this.score);
                try {
                    this.registry.set("lastResult", "defeat");
                    this.registry.set("lastScore", this.score);
                } catch (e) {}
            } catch (e) {}
            this.scene.start("MenuScene");
        }
    }

    updateControlsVisibility() {
        const v = !!this.controlsVisible;
        if (this.joystickBase) this.joystickBase.setVisible(v);
        if (this.joystickKnob) this.joystickKnob.setVisible(v);
        if (this.fireButton) this.fireButton.setVisible(v);
        if (this.settingsButton) this.settingsButton.setText(v ? "⚙" : "✖");
    }

    update(time, delta) {
        // responsive background sizing
        if (this.bg)
            this.bg.setDisplaySize(this.scale.width, this.scale.height);

        const speed = 260;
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
                // ensure base sits at default bottom-left area when idle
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

        if (this.space.isDown) this.attemptFire(time);
        if (this.touchFire) this.attemptFire(time);

        // reposition fire/settings buttons responsively
        if (this.fireButton)
            this.fireButton.setPosition(
                this.scale.width - 72,
                this.scale.height - 72
            );
        if (this.settingsButton)
            this.settingsButton.setPosition(this.scale.width - 16, 16);

        // enemy zigzag + maju mundur
        this.enemies.children.iterate((enemy) => {
            if (!enemy || !enemy.active) return;

            enemy.x += (enemy.speedX * enemy.directionX * delta) / 1000;
            if (enemy.x <= 50) enemy.directionX = 1;
            if (enemy.x >= this.scale.width - 50) enemy.directionX = -1;

            enemy.y += (enemy.speedY * enemy.directionY * delta) / 1000;
            if (enemy.y <= 40) enemy.directionY = 1;
            if (enemy.y >= 300) enemy.directionY = -1;
        });
    }
}
