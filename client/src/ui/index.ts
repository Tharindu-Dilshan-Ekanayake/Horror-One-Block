import FPS from './fps'
import Hotbar from './hotbar'
import Hud from './hud'
import InventoryScreen from './inventory'
import ContainerScreen from './container'
import { BACKPACK_SIZE } from '../../../server/src/sim/items.ts'
import { CHEST_SIZE } from '../../../server/src/sim/chests.ts'
import { armorTotals } from '../../../server/src/sim/combat.ts'
import WaypointLabels from './waypoints'
import Waypoints from '../waypoints'
import EnterScreen, { GAME_TITLE } from './enterScreen'
import { B, BLOCK_DEFS, containerSize } from '../../../server/src/sim/blocks.ts'
import { getItem } from '../items'
import { shownEffects } from '../../../server/src/sim/effects.ts'
import { installTooltips } from './tooltip'
import Control from '../control'
import Joystick, { touchActions } from './joystick'
import SignEditor from './sign'
import ChatBox from './chat'
import { fitLayout, fitLayoutNow, setGuiScale, setReserved } from './layout'
import OptionsScreen from './options'
import { actionsOfEvent, keyName, keybinds } from '../keybinds'
import { DIST_KEY, options, type ChangeSource, type OptionKey, type Options } from './options/store'
import { terrainUniforms } from '../voxel/material'
import { isMobile, onTouchMode } from '../utils'
import * as THREE from 'three'
import Network, { type PartyInfo, CLOSE_AFK, CLOSE_REPLACED, JoinGivenUp, WorldBusyError, isBadInvite, isWorldFull, isWorldInactive, isWorldMissing, isWorldPrivate, playedBefore, type Welcome, type WorldTarget } from '../network'
import { ApiError, parseWorldCode, quickPlay, quickPlayOneBlock, takeQuickPlay, type QuickPick } from '../network/api'
import IsleBar, { type IsleKey } from './isleBar'
import { linkedRoom, openedForRoom, wantsIsles } from './rooms'
import { PartyWait, TitleMenu } from '../horror/menu'
import type Lobby from '../horror/lobby'
import type HorrorPlay from '../horror/play'
import { stageInfo, type IslandView } from '../../../server/src/sim/oneblock.ts'
import { isBed } from '../../../server/src/sim/blocks.ts'
import type { SoloGame } from '../solo'
import type { VisitPanel } from './friends'
import type Videos from '../horror/videos'
import VoxelTerrain from '../voxel'
import GameWorld from '../world'
import { HOSTING_ID, boxity, type SettingKey } from '../bloxity'
import { DEFAULT_GRAPHICS, quality, qualityFromSetting } from '../bloxity/quality'
import { ANY_PLOT, EVENT_SPAWN, ISLES_LOOK_SEED, LAYOUT_SPAN, LAYOUT_VIEW_CHUNKS, NO_PLOT, PLOTS, PLOT_TURN, ROOM_SEATS, STARTER_HOTBAR, cellChunk, mayBuild, plotAt, plotSpawn, plotYaw, turnPoint, type VisitRow } from '../../../server/src/sim/plots.ts'
import { GEN_ISLES, GEN_LOBBY, isIslesGen } from '../../../server/src/sim/gens.ts'
import { AHEAD_MAX } from '../../../server/src/sim/ahead.ts'
import Home from '../saves/home'
import { bootDone, bootStep } from '../boot'
import { setLayoutWall } from '../control/physics'
import type { InvOp } from '../inventory'

type Spawn = { x: number; y: number; z: number }

/** send the waypoint list to the server at most this often (ms) */
const WAYPOINT_SYNC_MS = 500
/** single player: the map's picture in the list is taken again after this long (ms), as the game is paused */
const PICTURE_MS = 60_000
/** how a way into a room ended */
type WayEnd = 'joined' | 'full' | 'failed'
/** this device's player has flown in creative (then the "how to fly" hint is not shown again) */
const FLOWN_KEY = 'minebuild-flown'
const hasFlown = () => {
  try {
    return localStorage.getItem(FLOWN_KEY) === '1'
  } catch {
    return false
  }
}
/** on the way to another island at most this long (ms): then there anyway, its land coming in behind the loading screen */
const GO_MS = 4000
const ON_WAY = 'On the way...'
/** the page is the One Block horror (a title menu, no islands made ahead), not the pixel islands */
const HORROR = !wantsIsles()
/** its rooms seat this many (the server: sim/oneblock.ts ISLE_SLOTS) */
const PARTY_SEATS = 16
/** a horror world's connection lost: joined again this many times, then the title menu */
const BACK_TRIES = 5
/** the horror's void: below this a player has fallen off, and it costs this much */
const VOID_Y = -8
const VOID_HARM = 8
/** in the horror blocks break this many times as fast */
const HORROR_QUICK = 1.8
/** under the buttons while there is no room: nobody has to wait for one */
const WAIT_JOIN = 'Connecting... you can build already'
const WAIT_LOST = 'Connection lost: you can go on building'
/** until joining is tried again (ms): 2 to 5 s, and every 15 s once a minute has gone by (a bit apart: a whole room drops at once) */
const retryPause = (tries: number) => (tries < 12 ? Math.min(5, 2 + tries) : 15) * 1000 + Math.random() * 800
/** the island's other place in the room is waited for at most this long (ms) */
const SHIFT_MS = 6000
const markFlown = () => {
  try {
    localStorage.setItem(FLOWN_KEY, '1')
  } catch {
    // private mode: the hint just shows again
  }
}

export default class UI {
  private canvas: HTMLElement | null = null
  constructor(terrain: VoxelTerrain, control: Control, network: Network, world: GameWorld, renderer?: THREE.WebGLRenderer) {
    this.canvas = renderer?.domElement ?? null
    this.terrain = terrain
    this.network = network
    this.control = control
    this.world = world
    this.fps = new FPS(renderer)
    this.fps.viewChunks = () => terrain.radius
    // inventory changes go through the world: server-checked in multiplayer
    const ops = (op: InvOp) => world.invOp(op)
    this.hotbar = new Hotbar(control.inventory, ops)
    this.hud = new Hud(control.survival)
    control.inventory.onChange(() => this.hud.setArmor(armorTotals(control.inventory.equip).points))
    this.inventoryScreen = new InventoryScreen(control.inventory, ops)
    // the screen over the land being made when a world opens (no standing in an empty sky), and over a
    // long jump (a respawn, another island) to land not drawn yet
    this.enterScreen = new EnterScreen(terrain, control)
    this.enterScreen.onDone = () => {
      // (the loading is over: quality's grace starts again)
      quality.playStarted()
      for (const f of this.onceIn.splice(0)) f()
      this.onIn?.()
    }
    control.onFar = (x, z) => this.playing && this.enterScreen.showIfNeeded(x, z)
    // the My Island / Event Island button (H too); a block off one's own island says whose it is
    this.isleBar = new IsleBar(
      () => this.goAcross(),
      () => void this.openVisit(),
      () => this.goBoating(),
      a => this.keyOf(a)
    )
    control.onRefused = () => this.notMine()
    // back in a room after a drop: the player's island may be in another place there
    network.onWelcomeBack = w => {
      if (!this.playing || this.world.local || !this.world.isles) return
      this.endShift()
      this.plotMoved(w.plot ?? NO_PLOT)
    }
    // the island's copy on this device, to open the game on (saves/home.ts)
    this.home = new Home(terrain)
    this.home.bag = () => control.inventory.snapshot()
    terrain.onEdit = (x, _y, z) => this.home.touched(x, z)
    // before the room is in: what only a room can do
    world.onWait = () => this.waitToast('that works in a moment')
    installTooltips()
    this.backpackScreen = new ContainerScreen(control.inventory, ops, {
      title: 'Backpack',
      space: 'pack',
      size: BACKPACK_SIZE,
      slots: () => control.inventory.pack,
      locked: () => control.inventory.openPack
    })
    this.chestScreen = new ContainerScreen(control.inventory, ops, {
      title: n => (world.chest && this.terrain.getBlock(...(world.chest.key.split(',').map(Number) as [number, number, number])) === B.barrel ? 'Barrel' : n > CHEST_SIZE ? 'Large Chest' : 'Chest'),
      space: 'chest',
      size: CHEST_SIZE * 2,
      slots: () => world.chest?.slots ?? null
    })
    // content phase 11: a launcher / dropper / crafter (3 x 3), a funnel or a funnel cart (5)
    const machineTitle = () => {
      const key = world.chest?.key ?? ''
      if (key[0] === 'c') return 'Cart with Funnel'
      const id = this.terrain.getBlock(...(key.split(',').map(Number) as [number, number, number]))
      return getItem(BLOCK_DEFS[id]?.name)?.name ?? 'Machine'
    }
    this.machineScreen = new ContainerScreen(control.inventory, ops, { title: machineTitle, space: 'chest', size: 9, slots: () => world.chest?.slots ?? null, cls: 'machine9-screen' })
    this.funnelScreen = new ContainerScreen(control.inventory, ops, { title: machineTitle, space: 'chest', size: 5, slots: () => world.chest?.slots ?? null, cls: 'machine5-screen' })
    // while an inventory / chest / machine screen is open the touch buttons shrink to a close button:
    // one class on .touch-ui, set when a screen shows or hides (a body:has(...) rule for this made the
    // browser restyle the whole page on every open and close, a 40 ms stall on phones)
    const invOpen = () => {
      const open = !!document.querySelector('.inv-screen:not(.hidden)')
      document.querySelector('.touch-ui')?.classList.toggle('inv-open', open)
      if (open !== this.invScreenOpen) this.screenToast(open)
    }
    const invWatch = new MutationObserver(invOpen)
    this.watchScreen = el => {
      invWatch.observe(el, { attributes: true, attributeFilter: ['class'] })
      // (chests, furnaces, traders, machines, the backpack: the same close button as the bag's)
      if (el.querySelector('.inv-x')) return
      const x = document.createElement('button')
      x.type = 'button'
      x.className = 'inv-x'
      x.title = 'Close (Esc)'
      x.setAttribute('aria-label', 'Close')
      x.textContent = '\u2715'
      x.addEventListener('click', () => this.closeScreens())
      el.append(x)
    }
    document.querySelectorAll<HTMLElement>('.inv-screen').forEach(this.watchScreen)
    world.onCartOpen = size => {
      if (!this.playing || this.anyScreenOpen()) return
      const screen = size === 5 ? this.funnelScreen : this.chestScreen
      if (!screen.show()) return
      control.audio.playSound('wood')
      boxity.screen('panel')
      !isMobile && control.control.unlock()
    }
    // burning: flames lick up the screen
    this.burnEl.className = 'burn-overlay hidden'
    document.body.appendChild(this.burnEl)
    this.joystick = new Joystick(control, renderer?.domElement as HTMLCanvasElement)
    // waypoints (B): labels in the world (the islands have no map)
    this.waypoints = new Waypoints()
    this.labels = new WaypointLabels(control.camera, this.waypoints)
    document.body.classList.toggle('mobile', isMobile)
    // touch <-> mouse while playing (a touch screen laptop, DevTools' device toolbar): swap the controls
    onTouchMode(touch => {
      fitLayoutNow()
      if (touch) {
        // the mouse lock goes without opening the pause menu (pointerlockchange sees touch mode)
        if (document.pointerLockElement) document.exitPointerLock()
        if (this.playing) {
          this.joystick.init()
          this.joystick.setVisible(!this.menuOpen)
        }
      } else this.joystick.setVisible(false)
    })
    // the HUD fits every screen; touch controls size to it
    fitLayout()
    // where Boxity's toolbar and chat lie: the game's own buttons keep clear (ui/layout.ts)
    boxity.onAreas.on(setReserved)
    setReserved(boxity.areas)
    // multiplayer: the player's own changes go to the server (saved with their progress)
    let syncTimer: ReturnType<typeof setTimeout> | null = null
    this.waypoints.onChange(byPlayer => {
      if (!byPlayer || !network.connected || syncTimer) return
      syncTimer = setTimeout(() => {
        syncTimer = null
        if (network.connected) network.sendWaypoints(this.waypoints.list)
      }, WAYPOINT_SYNC_MS)
    })

    this.crossHair.className = 'cross-hair hidden'
    this.crossHair.innerHTML = '+'
    // the attack indicator: fills up again after each swing (hidden when ready)
    this.chargeEl.className = 'attack-charge hidden'
    this.chargeEl.appendChild(document.createElement('div'))
    this.crossHair.appendChild(this.chargeEl)
    document.body.appendChild(this.crossHair)
    this.hotbar.setVisible(false)
    this.refreshRoomButtons()

    // the boot screen is up until the player is in
    boxity.screen('lobby')

    // the pause menu's Resume
    this.play?.addEventListener('click', () => {
      if (!this.playing) return
      if (isMobile || this.inLobby) this.onPlay()
      else control.control.lock()
    })

    // the islands are the game's one kind of map (style.css body.ground-game). There is no title page (the
    // user, 2026-12-28: "load straight into the server"): the game opens in a room, on the player's own island
    if (HORROR) this.horrorSetup()
    else document.body.classList.add('ground-game')
    this.exitBtn?.addEventListener('click', () => void this.exitSolo())

    // a world open on another server: keep retrying, the player can retry now or give up
    this.busyEl.className = 'busy-panel world-busy hidden'
    this.busyEl.innerHTML = `
      <div class="busy-box">
        <div class="busy-title">Your world is busy on another server, retrying...</div>
        <div class="busy-world"></div>
        <div class="busy-next"></div>
        <div class="busy-buttons">
          <button class="button busy-retry">Retry</button>
          <button class="button busy-cancel">Cancel</button>
        </div>
      </div>`
    document.body.appendChild(this.busyEl)
    this.busyEl.querySelector('.busy-retry')!.addEventListener('click', () => this.busyTarget && void this.joinWorld(this.busyTarget, { fromPanel: true }))
    this.busyEl.querySelector('.busy-cancel')!.addEventListener('click', () => {
      this.leaveRoom()
      this.playPublic('That map is still busy on another server.')
    })

    // onto the player's own island (openLocalIsles), as a room with a free place is joined; or, opened by a
    // friend's invite link (its room code) or Boxity's Join button (?roomId=), that room
    setTimeout(() => {
      if (!openedForRoom()) return HORROR ? this.showTitle() : this.playPublic()
      const linked = linkedRoom()
      const wanted = new URLSearchParams(location.search).get('roomId')
      if (!HORROR || linked || !wanted) return void this.enter(() => this.joinWorld(linked ?? {}))
      // (Boxity's Invite from the lobby: into that lobby; from a world: into the world)
      void network.isLobby(wanted).then(async lobby => {
        if (!lobby) return this.enter(() => this.joinWorld({}))
        void this.loadLobby().then(l => (l.wanted = wanted)).catch(() => undefined)
        this.showTitle()
      })
    }, 0)

    // the connection dropped: the player goes on on their island as it is here while the room is joined again (the
    // pill counts down to each try); sent away (idle, another tab): a panel says why, with a button back in
    network.onDisconnect = code => {
      !isMobile && control.control.unlock()
      this.leaveRoom()
      if (code === CLOSE_AFK || code === CLOSE_REPLACED) {
        const why =
          code === CLOSE_AFK
            ? `You were idle${network.afkMinutes >= 1 ? ` for ${network.afkMinutes} minute${network.afkMinutes === 1 ? '' : 's'}` : ''}, so you left the map to free your place.`
            : 'You joined this map from another tab or device.'
        this.showAway(why)
      } else if (HORROR) {
        this.fail('The connection to the world was lost.', true)
        this.horrorFailed(true)
      } else {
        this.openLocalIsles()
        this.fail('The connection to the map was lost.', true)
        this.localFailed(true)
      }
    }
    // (urgent: it shows over an open inventory too)
    network.onAfkWarn = seconds => this.toast(`You are idle: move or you will leave the world in ${seconds} s`, 2800, true)

    // ---- Options (the menu's Options... button, ui/options), kept on this device
    this.optionsScreen = new OptionsScreen({
      graphics: { choice: () => quality.choice(), current: () => quality.get().name, choose: c => quality.choose(c), default: DEFAULT_GRAPHICS },
      touchActions: { get: () => touchActions(), set: v => this.setTouchActions(v) },
      fullscreen: { get: () => this.isFullscreen(), set: on => this.setFullscreen(on) },
      // (read when the page opens: the SDK may come after the menu)
      get customizeSkin() {
        return boxity.isEmbedded() ? () => boxity.showCustomizer() : null
      },
      onOpen: () => boxity.screen('panel'),
      onClose: () => {
        if (!this.overBag) return boxity.screen('menu')
        this.overBag = false
        this.backToGame()
      }
    })
    this.bagMenu()
    this.setting?.addEventListener('click', () => this.optionsScreen.open())
    control.tapActions = touchActions() === 'tap'
    // what each option does: now, and whenever one changes
    const applyOptions = (o: Readonly<Options>, changed: readonly OptionKey[] | null, from: ChangeSource) => {
      const has = (k: OptionKey) => !changed || changed.includes(k)
      if (has('fov')) control.setFov(o.fov)
      if (has('distLow') || has('distMedium') || has('distHigh')) this.applyDistance()
      if (has('gui')) setGuiScale(o.gui)
      if (has('showFps')) this.fps.setVisible(o.showFps)
      if (has('master')) control.audio.setMasterVolume(o.master / 100)
      if (has('music')) {
        control.audio.setMusicVolume(o.music / 100)
        control.audio.setDisabled(o.music === 0)
      }
      if (has('sfx')) control.audio.setEffectsVolume(o.sfx / 100)
      if (has('sensitivity')) control.control.pointerSpeed = o.sensitivity / 100
      if (has('invert')) control.control.invertY = o.invert
      if (has('chat')) this.chat.setShown(this.playing && this.chatOn())
      // the player's own changes go to Boxity's settings as well (Boxity's own come in as 'boxity')
      if (!changed || from !== 'player') return
      const out: Partial<Record<SettingKey, number | boolean>> = {}
      if (has('master')) out.master_volume = o.master
      if (has('music')) out.music_volume = o.music
      if (has('showFps')) out.show_fps = o.showFps
      if (has('sensitivity')) out.camera_sensitivity = o.sensitivity / 100
      if (has('chat')) out.enable_chat = o.chat
      if (Object.keys(out).length) boxity.setSetting(out)
    }
    applyOptions(options.get(), null, 'player')
    options.onChange(applyOptions)

    // quality preset (auto-detect, Boxity graphics_quality, or FPS drop) sets the view distance
    // a soft click for every button
    document.addEventListener('click', e => {
      if ((e.target as HTMLElement | null)?.closest?.('.button, button')) control.audio.playEffect('click')
    })
    this.terrain.regionRebuilds = quality.get().regionRebuilds
    this.terrain.setGrass(quality.get().grass)
    this.terrain.setFlowers3d(quality.get().flowers3d)
    this.terrain.setLod(quality.get().lodChunks)
    quality.onChange(p => {
      terrainUniforms.uPlantFar.value = p.plantDistance
      this.terrain.setGrass(p.grass)
      this.terrain.setFlowers3d(p.flowers3d)
      this.terrain.setLod(p.lodChunks)
      this.terrain.regionRebuilds = p.regionRebuilds
      this.terrain.setRadius(this.terrain.radius, p.meshMargin)
      this.applyDistance()
      this.optionsScreen?.levelChanged()
    })

    // ---- Boxity settings (strings) -> game
    boxity.onSetting.on(({ key, value }) => {
      switch (key) {
        case 'master_volume':
          options.set({ master: Math.round(parseFloat(value) || 0) }, 'boxity')
          break
        case 'music_volume':
          options.set({ music: Math.round(parseFloat(value) || 0) }, 'boxity')
          break
        case 'graphics_quality':
          quality.set(qualityFromSetting(value))
          break
        case 'show_fps':
          options.set({ showFps: value === 'true' }, 'boxity')
          break
        case 'camera_sensitivity': {
          // Boxity: 0.1 - 5 (a multiplier); the options: 10 - 300 %
          const s = parseFloat(value)
          options.set({ sensitivity: Number.isFinite(s) ? Math.round(s * 100) : 100 }, 'boxity')
          break
        }
        case 'enable_chat':
          options.set({ chat: value !== 'false' }, 'boxity')
          break
        case 'fullscreen':
          this.boxityFullscreen = value === 'true'
          boxity.requestFullscreen(this.boxityFullscreen)
          this.optionsScreen.refresh()
          break
      }
    })

    // ---- Boxity auth: the ONE subscription drives the whole auth UI
    boxity.onUser.on(user => this.renderPlayer(user))
    // no Boxity at all (no SDK): no user event ever comes; the tag shows the guest name now
    this.renderPlayer(boxity.getUser())

    // ---- Boxity menu "Reset Character": instant respawn at the spawn point
    boxity.onRespawn.on(() => {
      if (!this.playing) return
      if (this.hud.deathOpen) this.hud.hideDeath()
      this.videos?.respawned()
      control.respawn(this.spawn.x, this.spawn.y, this.spawn.z)
    })

    // ---- survival: death and respawn
    control.survival.onDeath = () => this.onDie()
    this.hud.onRespawn = () => this.onRespawn()

    // ---- farming: hoe and bone meal
    control.onUse = (x, y, z) => world.useOn(x, y, z)
    control.onTrample = (x, y, z) => world.trample(x, y, z)
    // chairs: how to get up, the first few times
    let sitTips = 0
    control.onSit = on => {
      if (on && sitTips++ < 3) this.toast('Jump or Sneak to stand up')
    }
    // boats: how to row and get out, the first few times; why one did not go down
    let boatTips = 0
    world.onBoard = () => {
      if (boatTips++ < 3) this.toast(document.body.classList.contains('mobile') ? 'Row with the stick. Jump to get out' : 'Row with the walking keys. Jump to get out')
    }
    control.onNoRoom = () => this.toast('No room for a boat here: it needs 2 blocks each way')
    // creative flight: say how it works the first few times (and remember the player found it: no more
    // "how to fly" hint as creative worlds start)
    let flyTips = 0
    control.onFly = on => {
      this.joystick.syncButtons()
      if (on) markFlown()
      if (on && flyTips++ < 3)
        this.toast(document.body.classList.contains('mobile') ? 'Flying: Jump rises, the down arrow sinks, Land drops' : 'Flying: hold Space to rise, Shift or V to go down, double-tap W to fly fast. Double-tap Space to drop')
    }

    this.toastEl.className = 'toast'
    document.body.appendChild(this.toastEl)

    // ---- inventory / crafting screens
    control.onOpenCrafting = () => this.openInventory(3)
    const relock = () => {
      if (this.playing && !isMobile && !this.overBag) control.control.lock()
    }
    // world chat (T): lines from the server; what this player types goes to everyone in the world
    this.chat.onClose = relock
    // signs: written when put up, or with a right-click on one
    this.signEditor.onClose = relock
    this.signEditor.onDone = (x, y, z, lines) => world.writeSign(x, y, z, lines)
    control.onEditSign = (x, y, z) => {
      if (!this.playing || this.world.local || this.anyScreenOpen()) return
      this.signEditor.open(x, y, z, world.signLines(x, y, z))
      boxity.screen('panel')
      !isMobile && control.control.unlock()
    }
    this.chat.onSend = text => {
      if (network.solo || !network.sendChat(text)) this.toast('Chat is for maps with other players')
    }
    // survival multiplayer: the server picks where we come back after dying (apart from the others)
    network.onSpawnSpot = (x, y, z) => {
      this.spawn = { x, y, z }
      if (this.world.horror) control.voidSpot = this.spawn
    }
    network.onChat = (line, own) => {
      if (!this.chatOn()) return
      this.chat.add(line, own)
      if (!own && line.from && options.get().bubbles) network.remotePlayers.showLine(line.from, line.name, line.text)
    }
    this.joystick.onChat = () => this.openChat()
    control.onOpenBackpack = () => {
      if (!this.playing || this.anyScreenOpen()) return
      world.invOp({ op: 'openPack' })
      if (!this.backpackScreen.show()) return
      boxity.screen('panel')
      !isMobile && control.control.unlock()
    }
    // chests: the world checks it (and asks the server in multiplayer), then the screen shows its slots
    let opening = false
    control.onOpenChest = async (x, y, z) => {
      if (!this.playing || this.anyScreenOpen() || opening) return
      opening = true
      const ok = await world.openChest(x, y, z)
      opening = false
      const here = this.terrain.getBlock(x, y, z)
      const screen = containerSize(here) === 9 ? this.machineScreen : containerSize(here) === 5 ? this.funnelScreen : this.chestScreen
      if (!ok || !this.playing || this.anyScreenOpen() || !screen.show()) return
      control.audio.playSound('wood')
      boxity.screen('panel')
      !isMobile && control.control.unlock()
    }
    this.inventoryScreen.onClose = relock
    this.backpackScreen.onClose = relock
    this.chestScreen.onClose = relock
    this.machineScreen.onClose = relock
    this.funnelScreen.onClose = relock
    this.joystick.onInventory = () => {
      if (this.anyScreenOpen()) this.closeScreens()
      else this.openInventory(2)
    }
    // the bag box beside the hotbar (mouse and keys): as E
    this.hotbar.onBag = this.joystick.onInventory

    // keys (Options > Key Binds; defaults E inventory, B new waypoint,
    // F fullscreen; never P: Boxity's pause menu). Esc closes screens. Typing a name never triggers them.
    document.body.addEventListener('keydown', (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      const acts = actionsOfEvent(e)
      const inWorld = !!document.pointerLockElement && !control.survival.dead
      if (acts.includes('inventory')) {
        if (this.anyScreenOpen()) this.closeScreens()
        else if (inWorld) this.openInventory(2)
      }
      if ((acts.includes('chat') || (e.code === 'Slash' && !acts.length)) && inWorld && !this.anyScreenOpen()) {
        // the key itself is not typed into the box
        e.preventDefault()
        this.openChat()
      }
      if (acts.includes('waypoint') && inWorld) {
        const b = control.body
        this.waypoints.add('', b.x, b.y, b.z)
      }
      if (acts.includes('isleHome') && inWorld && this.world.isles && !this.anyScreenOpen()) this.goAcross()
      if (acts.includes('visit') && this.world.isles) {
        if (this.visitPanel?.isOpen) this.visitPanel.hide()
        else if (inWorld && !this.anyScreenOpen()) void this.openVisit()
      }
      if (acts.includes('boat') && inWorld && this.world.isles && !this.anyScreenOpen()) this.goBoating()
      if (e.key === 'Escape') this.closeScreens()
      if (acts.includes('fullscreen') && this.playing) this.setFullscreen(!this.isFullscreen())
    })


    // play / pause handler
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement) this.onPlay()
      else if (!this.anyScreenOpen() && !this.hud.deathOpen && this.playing && !isMobile && !this.inLobby) this.onPause()
    })

    // Boxity's menu lets go of the mouse and gives it back
    boxity.onPointerLock.on(on => {
      if (isMobile) return
      if (!on) return control.control.unlock()
      if (this.playing && !this.inLobby && !this.anyScreenOpen() && !this.hud.deathOpen && !control.control.isLocked) control.control.lock()
    })

    document.addEventListener('contextmenu', e => e.preventDefault())

    // click the world to grab the mouse again (its own canvas: the loading picture has some too)
    renderer?.domElement.addEventListener('click', (e: Event) => {
      e.preventDefault()
      if (!this.playing || (this.inLobby && !this.lobby!.firing) || this.anyScreenOpen() || this.hud.deathOpen) return
      !isMobile && control.control.lock()
    })
  }

  terrain: VoxelTerrain
  fps: FPS
  hotbar: Hotbar
  hud: Hud
  inventoryScreen: InventoryScreen
  private burnEl = document.createElement('div')
  private burnShown = false
  private effectsTimer = 0

  /** flames on the screen while burning */
  setBurning(on: boolean) {
    if (on === this.burnShown) return
    this.burnShown = on
    this.burnEl.classList.toggle('hidden', !on)
  }
  backpackScreen: ContainerScreen
  chestScreen: ContainerScreen
  machineScreen: ContainerScreen
  funnelScreen: ContainerScreen
  joystick: Joystick
  /** world chat (T) */
  chat = new ChatBox()
  signEditor = new SignEditor()
  waypoints: Waypoints
  labels: WaypointLabels
  /** the start / pause menu is showing */
  menuOpen = true
  /** a multiplayer join is running */
  private joining = false
  private busyEl = document.createElement('div')
  /** the world we keep trying while it is busy on another server */
  private busyTarget: WorldTarget | null = null
  private busyTimer: ReturnType<typeof setInterval> | null = null
  private busyAt = 0
  private toastEl = document.createElement('div')
  private toastTimer: ReturnType<typeof setTimeout> | null = null
  /** every shader the world may draw made now, while entering (set by main): not mid-play, when the
   *  first creature / dropped block / spark shows (a phone stalled a frame or more on each) */
  warmShaders: (() => void) | null = null
  network: Network
  control: Control
  world: GameWorld

  menu = document.querySelector('.menu')
  crossHair = document.createElement('div')
  private chargeEl = document.createElement('div')
  private chargeShown = -1

  // the pause menu's buttons
  play = document.querySelector('#play')
  setting = document.querySelector('#setting')
  private exitBtn = document.querySelector<HTMLButtonElement>('#exit-solo')
  /** the map played now, over the pause menu's buttons */
  private roomEl = document.querySelector<HTMLElement>('#menu-room')
  private roomName = ''
  /** from the player's own island to the event island in the middle, or from anywhere else home (the bar's button, H) */
  goAcross() {
    if (!this.playing || !this.world.isles) return
    const b = this.control.body
    const away = mayBuild(this.world.plot, Math.floor(b.x), Math.floor(b.z))
    const spot = away ? EVENT_SPAWN : plotSpawn(this.homeSlot)
    // (onto free cells there once its land is in: something may be built over the spot), looking over the
    // island from its gate, or north at what is on the event island
    this.goTo(spot.x, spot.y, spot.z, away ? 0 : plotYaw(this.homeSlot), '')
  }

  /**
   * To another island, smoothly (the user, 2026-12-28): when its land is not drawn yet (a short view
   * distance), it is made while the player still stands here, and they step onto it once it is there. No
   * loading screen, unless it takes longer than GO_MS. `say`: a hint on arrival.
   */
  private goTo(x: number, y: number, z: number, yaw: number, say: string) {
    const g = this.going
    g.x = x
    g.y = y
    g.z = z
    g.yaw = yaw
    g.say = say
    g.since = performance.now()
    g.on = true
    this.control.audio.playEffect('blink')
    if (this.enterScreen.landIn(x, z)) this.arrive()
    else {
      this.enterScreen.prepare(x, z)
      this.toast(ON_WAY, GO_MS)
    }
  }
  /** just before the first frame on the other island (main.ts: its triangles looked at now, not half a second on) */
  onArrive: (() => void) | null = null
  private going = { on: false, x: 0, y: 0, z: 0, yaw: 0, say: '', since: 0 }
  private goTimer = 0
  /** every few frames while on the way: there as soon as the land is in */
  private checkGoing() {
    if (++this.goTimer < 4) return
    this.goTimer = 0
    const g = this.going
    if (this.hud.deathOpen) this.stopGoing()
    else if (performance.now() - g.since > GO_MS || this.enterScreen.landIn(g.x, g.z)) this.arrive()
  }
  private arrive() {
    const g = this.going
    this.control.jumpTo(g.x, g.y, g.z)
    this.control.face(g.yaw)
    this.stopGoing()
    this.onArrive?.()
    if (g.say) this.toast(g.say, 4000)
    else if (this.toastText === ON_WAY) this.toast(ON_WAY, 0)
  }
  private stopGoing() {
    this.going.on = false
    this.terrain.prepare(null)
  }
  /** the bar at the top middle (My Island / Event Island, Invite) */
  isleBar: IsleBar
  /** the island "My Island" goes to: the player's own; single player, where all are: the one last stood on */
  private homeSlot = 0
  /** when the player was last told where to build (once in a while, not on every frame of a press) */
  private refusedAt = 0

  /** the My Island / Event Island key's name for a hint ('' on a phone: the button is tapped) */
  private acrossKey() {
    return this.keyOf('isleHome')
  }
  /** the key for what a button of the bar does ('' on a phone) */
  private keyOf(a: IsleKey) {
    const code = isMobile ? '' : keybinds.get(a)
    return code ? keyName(code) : ''
  }

  private waitedAt = 0
  /** no room yet, and something only a room can do was asked for (said once in a while) */
  private waitToast(what: string) {
    const now = performance.now()
    if (now - this.waitedAt < 2000) return
    this.waitedAt = now
    this.toast(`Joining the map: ${what}`, 2500)
  }

  /** the Boat button (R): into a boat close by or the player's own; in one: out of it */
  private goBoating() {
    if (!this.playing || !this.world.isles) return
    if (this.world.local) return this.waitToast('boats are ready in a moment')
    if (!this.world.boating) this.control.audio.playEffect('blink')
    this.world.callBoat()
  }

  /** a block off the player's own island was mined, placed or used: say whose it is, and where building is */
  private notMine() {
    const now = performance.now()
    // (their island is on its way to its place in the room: a moment)
    if (now - this.refusedAt < 3000 || !this.world.isles || this.shift) return
    this.refusedAt = now
    const t = this.control.target
    const b = this.control.body
    // (as much built before the room is in as is kept: sim/ahead.ts AHEAD_MAX)
    if (this.world.local && mayBuild(this.world.plot, Math.floor(b.x), Math.floor(b.z)) && this.world.ahead.length >= AHEAD_MAX) return this.waitToast('you can build on in a moment')
    if (t.valid && this.world.mayEdit(t.x, t.z) && this.world.onShore(t.x, t.y, t.z)) {
      this.toast('The shore keeps the sea out, so it cannot be broken. You can build on top of it!', 3500)
      return
    }
    const owner = t.valid ? this.world.ownerAt(t.x, t.z) : this.world.ownerAt(Math.floor(b.x), Math.floor(b.z))
    const key = this.acrossKey()
    const home = key ? `Press ${key} for your island` : 'Tap My Island to build on yours'
    this.toast(owner === 'event' ? `This is the event island. ${home}` : owner ? `This is ${owner}'s island: only they can build here. ${home}` : `You can build on your own island. ${home}`, 3500)
  }

  private hinted = false
  /** as the player comes in, once: this island is theirs */
  private isleHint() {
    if (this.hinted) return
    this.hinted = true
    const key = this.acrossKey()
    const yours = () => this.playing && this.toast(`This island is yours: only you can build here! ${key ? `Press ${key}` : 'Tap Event Island'} for the New Year event`, 7000)
    const hint = () => {
      if (!this.playing) return
      if (isMobile || document.pointerLockElement) return void yours()
      // (a computer: the game opened by itself, and the browser gives it the mouse only at a click)
      this.toast('Click to look around and build', 30_000)
      document.addEventListener('pointerlockchange', yours, { once: true })
    }
    setTimeout(hint, 900)
  }

  /** back in a room: the player's island in its place there; its builds moved and turned with it, so does the player standing on it */
  private plotMoved(slot: number, was = this.world.plot) {
    this.world.plot = slot
    if (slot >= 0) {
      this.network.plot = slot
      this.home.watch(slot, this.who(), true)
    }
    if (slot === was || slot < 0) return
    this.homeSlot = slot
    this.control.voidSpot = this.spawn = plotSpawn(slot)
    const b = this.control.body
    if (was >= 0 && !mayBuild(was, Math.floor(b.x), Math.floor(b.z))) return
    if (was < 0) this.control.jumpTo(this.spawn.x, this.spawn.y, this.spawn.z)
    else {
      const turns = (PLOT_TURN[slot] - PLOT_TURN[was]) & 3
      const [dx, dz] = turnPoint(b.x - PLOTS[was][0], b.z - PLOTS[was][1], 0, turns)
      this.control.jumpTo(PLOTS[slot][0] + dx, b.y, PLOTS[slot][1] + dz)
      this.control.turn((-turns * Math.PI) / 2)
    }
  }

  /** the player's island as this device last had it (saves/home.ts) */
  private home: Home
  /** whose island it is: the account's id, '' for a guest */
  private who() {
    return boxity.getUser()?._id ?? ''
  }

  /**
   * The room gave the player's island another place than the one it is at here (that one is taken): it comes in
   * there with its builds while they go on standing here, then they are there, as they stood. Nothing to see but
   * the islands round theirs.
   */
  private shift: { from: number; since: number } | null = null
  private checkShift() {
    const s = this.shift
    if (!s || ++this.goTimer < 4) return
    this.goTimer = 0
    const to = plotSpawn(this.world.plot)
    if (performance.now() - s.since > SHIFT_MS || (this.terrain.settled(this.world.plot) && this.enterScreen.landIn(to.x, to.z))) this.endShift()
  }
  private endShift() {
    const s = this.shift
    if (!s) return
    this.shift = null
    this.terrain.prepare(null)
    if (!this.world.online) return
    this.plotMoved(this.world.plot, s.from)
    // (whoever's island is there: its builds now)
    this.terrain.refreshPlot(s.from)
    this.onArrive?.()
  }

  // player badge (Boxity identity)
  badge = document.querySelector('#player-badge')
  badgePfp = document.querySelector('#player-pfp') as HTMLImageElement | null
  badgeName = document.querySelector('#player-name')
  badgeGems = document.querySelector('#player-gems')

  /** the Options screen (ui/options) */
  optionsScreen: OptionsScreen
  /** Boxity's portal is full screen (embedded: the page itself never is) */
  private boxityFullscreen = false

  private isFullscreen() {
    return boxity.isEmbedded() ? this.boxityFullscreen : !!document.fullscreenElement
  }

  /** full screen: Boxity's portal when embedded, else the page */
  private setFullscreen(on: boolean) {
    if (boxity.isEmbedded()) {
      this.boxityFullscreen = on
      boxity.requestFullscreen(on)
      this.optionsScreen.refresh()
    } else if (on && !document.fullscreenElement) document.body.requestFullscreen?.().catch(() => {})
    else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }

  /** touch actions: Attack / Use buttons, or tap & hold the world (kept on this device) */
  private setTouchActions(v: 'buttons' | 'tap') {
    this.joystick.setActions(v)
    this.control.tapActions = v === 'tap'
    try {
      localStorage.setItem('mc-touch-actions', v)
    } catch {
      // storage blocked: for this visit only
    }
  }

  playing = false
  spawn: Spawn = { x: 0.5, y: 64, z: 0.5 }

  // ------------------------------------------------------------ worlds

  /**
   * The render distance. The islands: all of them from anywhere, nothing to choose; only the islands' own
   * chunks are ever loaded (voxel/index.ts), far ones with simpler meshes (the preset's lodChunks), and the triangle
   * guard (main.ts) still pulls the view in while a view is heavy. LOW's short view (a slow phone at its
   * lowest resolution) wins. Elsewhere: the Options' distance for the graphics level in use.
   */
  private applyDistance() {
    const p = quality.get()
    if (this.world.isles) {
      this.terrain.setRadius(p.short ? p.renderDistance : LAYOUT_VIEW_CHUNKS)
      return
    }
    const chosen = options.get()[DIST_KEY[p.name]]
    const r = p.short ? Math.min(chosen, p.renderDistance) : Math.min(chosen, p.maxDistance)
    this.terrain.setRadius(Math.max(2, Math.min(8, r)))
  }

  /** the screen over the land being made (entering a world, a long jump) */
  enterScreen: EnterScreen
  /** that screen has just begun to fade (main.ts: the sound system) */
  onIn?: () => void
  /** what is said to the player once that screen is away (it would cover it) */
  private onceIn: (() => void)[] = []
  private whenIn(f: () => void) {
    if (this.enterScreen.open) this.onceIn.push(f)
    else f()
  }

  /**
   * put the player into the loaded world (terrain already started); title: the world's name for the
   * entering screen. soft: as the game starts (its shaders: main.ts, a program a task)
   */
  private enterWorld(pos: Spawn, spawn: Spawn, title: string, soft = false) {
    // the land round the player is made and drawn behind the entering screen (up already when the world
    // was chosen on this device; a multiplayer world: from here)
    this.enterScreen.show(title)
    this.spawn = spawn
    // the player's place first, and the land round it asked of the terrain worker at once: it generates
    // while the main thread builds the rest below (1.4 s on a slow phone that the worker used to sit out)
    this.control.respawn(pos.x, pos.y, pos.z)
    this.terrain.update()
    // the shaders (usually compiled while the room was joined already; soft: a program a task
    // under the entering screen, which waits for them: main.ts), then the creature models not built yet,
    // a slice at a time between the arriving chunks (not when each first walks into view)
    if (!soft) this.warmShaders?.()
    if (soft) setTimeout(() => this.inventoryScreen.warm(), 0)
    else this.inventoryScreen.warm()
    // (the islands: no creatures ever come, sim/session.ts; a model wanted all the same is built when first
    // seen. Asked of the world's kind, not world.isles: that one waits for the room)
    if (!isIslesGen(this.terrain.genVersion)) this.world.renderer.buildAllSoon()
    this.control.active = true
    this.control.paused = false
    this.enterScreen.start()
    this.onPlay()
  }

  /**
   * Join a room (matchmaker only: joinOrCreate with its worldId). A room busy on another server shows
   * the busy panel, which keeps retrying. fromPanel: a retry of the busy panel (one try each; the panel
   * is the retry loop). quick: Quick Play's pick (full: it picks again).
   */
  async joinWorld(target: WorldTarget, opts: { fromPanel?: boolean; quick?: boolean } = {}): Promise<WayEnd> {
    const fromPanel = !!opts.fromPanel
    this.leaveLobby()
    if (this.joining || (this.playing && !this.world.local)) return 'failed'
    this.joining = true
    const run = this.wayRun
    this.say('Connecting...')
    boxity.screen('lobby')
    try {
      const snap = await this.network.join(target, !fromPanel)
      this.hideBusy()
      // saved progress: position and stats from the server, inventory arrives as 'inv_state'
      const w = snap.welcome
      this.waypoints.set(w?.waypoints ?? [])
      // (the server always says; the event island otherwise)
      const plot = w?.plot ?? NO_PLOT
      const spawn = w?.spawn ?? (plot >= 0 ? plotSpawn(plot) : { ...EVENT_SPAWN })
      const horror = snap.mode === 'oneblock'
      const name = w?.publicName || w?.world || (horror ? GAME_TITLE : 'Pixel Island')
      // the islands made here meanwhile become the room's (the land stays, everyone's builds come in:
      // voxel goRemote), the player on their own as they are
      const inPlace = this.world.local && snap.gen === this.terrain.genVersion
      const from = this.world.plot
      // what they built meanwhile, before the land is asked for; not another player's (signed in since)
      const who = this.home.last?.who ?? null
      if (this.world.ahead.length && (who === null || who === this.who())) this.network.sendAhead(from, this.world.ahead)
      this.home.sent()
      this.world.enterRoom(plot)
      this.network.plot = plot
      this.isleBar.setStatus('')
      if (inPlace) {
        // (behind the entering screen: there at once)
        const wait = plot >= 0 && plot !== from && !this.enterScreen.covers
        this.terrain.goRemote(snap.seed, wait ? from : -1)
        this.spawn = spawn
        if (wait) {
          this.shift = { from, since: performance.now() }
          this.enterScreen.prepare(spawn.x, spawn.z)
          this.home.watch(plot, this.who(), true)
        } else this.plotMoved(plot, from)
        this.connectTries = 0
        // (the room's builds and players coming in are not a slow device: quality's grace starts again)
        quality.playStarted()
        this.chat.setShown(this.chatOn())
        performance.mark('mb:room')
      } else {
        // (whose block is where came with the welcome)
        const blocks = this.world.oneBlocks
        this.world.stop()
        this.world.oneBlocks = blocks
        this.terrain.newWorld(snap.seed, [], true, snap.gen)
        this.world.plot = plot
        if (!horror) this.home.watch(plot, this.who(), true)
        if (horror) this.beginHorror(w)
        this.enterWorld(w?.pos ?? spawn, spawn, horror ? GAME_TITLE : name, horror)
        // everyone comes in by their gate, looking over their island
        if (this.world.isles) this.control.face(plotYaw(plot))
      }
      this.settle(w, snap.mode === 'creative')
      // why this is not the room they were after
      const why = this.elsewhere
      this.elsewhere = ''
      if (why) this.whenIn(() => setTimeout(() => this.playing && this.toast(why, 5000), 900))
      if (this.world.isles) this.whenIn(() => this.isleHint())
      if (w && !w.persistent) console.log('[multiplayer] playing as a guest: progress on this server is not saved')
      // the room's code, for Invite (a private one's whole code: the server tells its maker and the friends who
      // came in with it)
      const code = w?.invite || (w?.world && target.invite ? `${w.world}-${target.invite}` : '')
      this.roomCode = w?.private ? code : (w?.world ?? '')
      this.roomName = horror ? (this.roomCode ? `Your code: ${this.roomCode}` : '') : w?.private ? `${name} - private room` : `${name} - open to everyone`
      this.showParty()
      this.refreshRoomButtons()
      // the connection lost later: back into this same map (never another new one)
      if (w?.world) {
        const back: WorldTarget = { worldId: w.world, ...(code.includes('-') ? { invite: code.split('-')[1] } : {}) }
        this.localWay = () => this.joinWorld(back)
      }
      return 'joined'
    } catch (e) {
      // the player went elsewhere meanwhile: nothing to say
      if (e instanceof JoinGivenUp || run !== this.wayRun) return 'failed'
      if (e instanceof WorldBusyError) {
        // still busy: (re)start the panel's countdown, unless the player gave up meanwhile
        if (!fromPanel || this.busyTarget) this.showBusy(target, e.worldId)
        return 'failed'
      }
      if (fromPanel) this.hideBusy()
      // full: Quick Play picks another room
      if (isWorldFull(e) && opts.quick) return 'full'
      console.error('[multiplayer] could not connect', e)
      if (isWorldMissing(e)) this.fail('There is no map with that code.', false)
      else if (isBadInvite(e)) this.fail('That code is not right. Check it with your friend.', false)
      else if (isWorldFull(e)) this.fail(`That map is full right now (${HORROR ? PARTY_SEATS : ROOM_SEATS} players).`, false)
      else if (isWorldPrivate(e)) this.fail('That map is private: you need its full code, like W05-7KQ.', false)
      else if (isWorldInactive(e)) this.fail('Nobody has played that map for a while, so only its builders can open it.', false)
      else this.fail('Could not reach the server.', true)
      // (the panel's retries are nobody else's to answer for)
      if (fromPanel) this.localFailed()
      return 'failed'
    } finally {
      if (run === this.wayRun) this.joining = false
    }
  }

  /** what every map played has in common, once it is in */
  private settle(w: Welcome | null, creative: boolean) {
    // the layout's edge is a wall, and a fall out of the world (dug through the bottom) lands back by one's own dock
    const isles = this.world.isles
    this.homeSlot = Math.max(0, this.world.plot)
    setLayoutWall(isles)
    this.control.voidSpot = isles ? plotSpawn(this.homeSlot) : this.world.horror ? this.spawn : null
    // the whole layout in view: so is everyone in the room, with their real avatar
    this.network.remotePlayers.viewRange = isles ? LAYOUT_SPAN : 0
    this.applyDistance()
    if (w?.survival) this.control.survival.load(w.survival)
    // the room's game mode (creative: the server runs it so too)
    this.world.setCreative(creative)
    this.dueFlyHint()
  }

  // ------------------------------------------------------------ single player

  /** single player's map being played (solo/); null: a room, or nothing */
  private solo: SoloGame | null = null
  /** a small picture of what is on screen, as a JPEG data URL (main.ts draws it); '' none */
  snapshot: (() => string) | null = null

  /** into one of the player's own maps on this device (id: '' makes a new one), with no server at all */
  async playSolo(id: string, name: string) {
    this.leaveLobby()
    if (this.entering || this.joining || this.playing) return
    this.entering = true
    // (at the tap: the rest takes a moment, and the browser gives the mouse only to a click)
    this.title?.close()
    this.enterScreen.show(HORROR ? GAME_TITLE : name)
    this.enterScreen.step('Opening your map')
    boxity.screen('lobby')
    this.grabMouse()
    let game: SoloGame | null = null
    try {
      const { openMap } = await import('../solo')
      game = await openMap(id, name, () => this.soloTrouble(), HORROR ? 'oneblock' : 'plots')
      const snap = await this.network.joinSolo(game.room.asRoom())
      const w = snap.welcome
      this.solo = game
      this.waypoints.set(w?.waypoints ?? [])
      const spawn = w?.spawn ?? plotSpawn(0)
      const blocks = this.world.oneBlocks
      this.world.stop()
      this.world.oneBlocks = blocks
      this.terrain.newWorld(snap.seed, [], true, snap.gen)
      // (single player: all six islands are the player's)
      if (HORROR) this.beginHorror(w)
      else this.world.plot = ANY_PLOT
      this.enterWorld(w?.pos ?? spawn, spawn, HORROR ? GAME_TITLE : game.name, true)
      this.control.face(0)
      this.settle(w, !HORROR)
      this.roomName = `${game.name} - saved on this device`
      this.refreshRoomButtons()
      const hint = id ? 'Welcome back! Your map saves by itself' : 'All six islands are yours: build anything! It saves by itself'
      if (!HORROR) this.whenIn(() => setTimeout(() => this.solo === game && this.toast(hint, 5000), 600))
    } catch (e) {
      console.error('[solo] could not open the map', e)
      this.network.leave()
      game?.close()
      this.solo = null
      this.entering = false
      if (HORROR) this.leaveRoom()
      this.playPublic(e instanceof Error && e.name === 'SoloError' ? e.message : 'This map could not be opened. Check the internet connection once, then try again.')
    } finally {
      this.entering = false
    }
  }
  private troubleAt = -Infinity
  /** a save did not go through: said at most every half minute */
  private soloTrouble() {
    const now = performance.now()
    if (now - this.troubleAt < 30_000) return
    this.troubleAt = now
    this.toast('This map could not be saved: free some space on this device', 6000, true)
  }
  /** single player: the map's picture for the list, from what is on screen */
  private takePicture() {
    const url = this.snapshot?.()
    if (url) this.solo?.picture(url)
  }

  /** out of a single player map (the pause menu), saved first, into a room */
  private leaving = false
  async exitSolo() {
    const solo = this.solo
    if (this.leaving) return
    if (!solo) {
      // a party world: to the title menu (the world stays with the others)
      if (!HORROR) return
      this.leaveRoom()
      return this.showTitle()
    }
    this.leaving = true
    if (this.exitBtn) this.exitBtn.textContent = 'Saving...'
    this.takePicture()
    const saved = await solo.save()
    this.leaving = false
    this.leaveRoom()
    this.playPublic(saved ? '' : 'Your last changes could not be saved: this device is out of space, or its storage is blocked.')
  }

  /**
   * Quick Play: the server picks the busiest room with a free seat, or a new room is made when every
   * one is full. A room that filled up meanwhile: pick again.
   */
  async quickPlay(): Promise<WayEnd> {
    for (let attempt = 0; attempt < 3; attempt++) {
      let pick: QuickPick
      try {
        // (the first pick was asked for as the page started: network warmJoin)
        pick = await ((attempt === 0 && takeQuickPlay('plots')) || quickPlay([], 'plots'))
      } catch (e) {
        this.fail(e instanceof ApiError && e.kind === 'offline' ? 'Could not reach the server.' : 'Maps are not available right now.', true)
        return 'failed'
      }
      const target: WorldTarget = pick.worldId ? { worldId: pick.worldId } : { create: true, mode: 'plots', publicName: 'Pixel Island' }
      this.say(pick.worldId ? 'Joining a map...' : 'Opening a new map...')
      const r = await this.joinWorld(target, { quick: true })
      if (r !== 'full') return r
    }
    this.fail('Every map filled up just now.', true)
    return 'failed'
  }

  // ------------------------------------------------------------ the way into a room

  /** the boot screen (index.html) is up: it stays until the player is on the islands */
  private bootUp = true
  /** the first frame is drawn (main.ts firstFrame) */
  private framed = false
  /** main.ts, once the first frame is drawn: the boot screen goes as soon as there is something under it */
  firstFrame() {
    this.framed = true
    if (this.playing || this.busyTarget || this.title?.isOpen) this.endBoot()
  }
  /** the boot screen away (the entering screen under it looks the same: it seems to carry on) */
  private endBoot() {
    if (!this.bootUp || !this.framed) return
    this.bootUp = false
    bootDone()
  }

  /** the mouse is the game's from a click (the browser gives it only to a click) */
  private grabMouse() {
    if (!isMobile) this.control.control.lock()
  }

  /** what became of the room the player was after: said once they are in another one */
  private elsewhere = ''
  private publicWay = () => this.joinPublic()
  /** into a room open to everyone; why: what happened to the one the player was in or after */
  private playPublic(why = '') {
    if (HORROR) return this.showTitle(why)
    this.stopRetry()
    this.connectTries = 0
    this.elsewhere = why
    void this.enter(this.publicWay)
  }

  /**
   * Sent away (idle too long, the same player in another tab): why, and a button back in. Nothing is joined
   * until it is pressed: a page left open takes no place in a room.
   */
  private awayEl: HTMLElement | null = null
  private showAway(why: string) {
    if (!this.awayEl) {
      const el = (this.awayEl = document.createElement('div'))
      el.className = 'busy-panel hidden'
      el.innerHTML = '<div class="busy-box away-box" role="dialog" aria-modal="true"><div class="busy-title">' + GAME_TITLE + '</div><div class="away-why"></div><button class="button">Play</button></div>'
      el.querySelector('button')!.addEventListener('click', () => {
        el.classList.add('hidden')
        if (navigator.onLine) this.grabMouse()
        void this.enter(this.localWay)
      })
      document.body.appendChild(el)
    }
    this.connectTries = 0
    // (no hint of the play left over beside it)
    this.toastEl.classList.remove('show')
    this.toastUntil = 0
    this.awayEl.querySelector('.away-why')!.textContent = why
    this.awayEl.classList.remove('hidden')
    boxity.screen('menu')
  }

  /** the one line saying what is happening on the way in: the bar's once the player walks about, else the boot screen's or the entering screen's */
  private say(text: string) {
    if (this.world.local) {
      this.isleBar.setStatus(this.waitLine)
      this.enterScreen.roomStep = text
    } else if (this.bootUp) bootStep(text, 97)
    else this.enterScreen.step(text)
  }
  /** why the last way in failed, and whether trying again by itself may help (the server, not the code) */
  private failure = ''
  private failureRetry = false
  private fail(why: string, retry: boolean) {
    this.failure = why
    this.failureRetry = retry
  }

  /** a way in is running (one at a time) */
  private entering = false
  /** counts the ways in given up (leaveRoom): one still running then says and does nothing more */
  private wayRun = 0
  /**
   * Into a room by `way`, as the game opens (or again, after the connection was lost): the land is made on
   * this device while it runs (openLocalIsles). A failure that may pass is tried again by itself; any other
   * leads into another room.
   */
  private async enter(way: () => Promise<WayEnd>) {
    if (this.entering || this.joining) return
    this.entering = true
    const run = this.wayRun
    if (HORROR && !this.playing) {
      this.title?.close()
      if (!this.bootUp || this.framed) {
        this.enterScreen.show(GAME_TITLE)
        this.enterScreen.step('Connecting...')
        this.endBoot()
      }
    } else if (!this.playing) {
      // the island as this device last had it (a few ms; saves/home.ts READ_MS at most)
      await this.home.ready
      if (run !== this.wayRun) return
      this.openLocalIsles()
    }
    // (a failure: the player walks on, and it is tried again the same way)
    this.localWay = way
    if (!navigator.onLine) {
      this.entering = false
      this.fail('No internet connection.', true)
      this.localFailed()
      return
    }
    this.failure = ''
    this.failureRetry = false
    try {
      const r = await way()
      // (given up; or the busy panel retries by itself)
      if (r === 'joined' || run !== this.wayRun || this.busyTarget) return
      this.localFailed()
    } finally {
      if (run === this.wayRun) this.entering = false
    }
  }

  /**
   * Straight onto the player's own island (the user, 2026-12-28: "directly onto my island, fast, nothing in
   * between"), whatever the server does: one that slept takes up to half a minute to start. The land is the same in
   * every map (sim/worldgen.ts generateIslands), so it is made here, with the player's builds and bag as this device
   * last had them (saves/home.ts); behind the entering screen until it is drawn. They build at once (world put); the
   * room comes in under them, the island in the same place if it is free there (joinWorld).
   */
  private openLocalIsles() {
    if (this.playing) return
    // (first time here: any of the six)
    const last = this.home.last
    const slot = last?.slot ?? Math.floor(Math.random() * PLOTS.length)
    this.terrain.newWorld(ISLES_LOOK_SEED, [], false, GEN_ISLES)
    if (last) {
      const [ox, oz] = cellChunk(slot)
      for (const c of last.chunks) this.terrain.layEdits(ox + c.cx, oz + c.cz, c.packed)
    }
    this.home.watch(slot, last?.who ?? null)
    this.network.plot = this.homeSlot = slot
    this.waypoints.set([])
    // (the islands' rooms are creative: the room says so again once in)
    this.world.setCreative(true)
    // the player's bag; a new player's: the building blocks they start with (the room's own takes its place once
    // in: the server gives the same to an empty hotbar)
    const inv = this.control.inventory
    if (last?.bag && inv.slots.every(s => !s)) inv.loadSnapshot(last.bag)
    if (inv.slots.every(s => !s)) {
      STARTER_HOTBAR.forEach((id, i) => (inv.slots[i] = { id, count: 64 }))
      inv.changed()
    }
    this.network.remotePlayers.viewRange = LAYOUT_SPAN
    this.applyDistance()
    this.world.goLocal(slot, this.home.last!.ahead)
    const spot = plotSpawn(slot)
    this.enterWorld(spot, spot, GAME_TITLE, true)
    this.control.face(plotYaw(slot))
    setLayoutWall(true)
    this.control.voidSpot = spot
    // played before, but this device never kept their island: better the room's a moment later than a bare one
    if (!last && playedBefore()) this.enterScreen.waitRoom = () => !this.world.local
    this.whenIn(() => this.isleHint())
    this.roomName = 'Joining the map...'
    this.refreshRoomButtons()
    this.isleBar.setStatus((this.waitLine = WAIT_JOIN))
    performance.mark('mb:local')
  }
  // ------------------------------------------------------------ the One Block horror (horror/)

  /** its title menu, the screen a party waits on, and what is on the screen in play (null: not loaded yet) */
  private title: TitleMenu | null = null
  private party: PartyWait | null = null
  horror: HorrorPlay | null = null
  /** the scene its labels and skyline are drawn in (main.ts) */
  scene: THREE.Scene | null = null
  private watchScreen: (el: HTMLElement) => void = () => {}
  private isle: IslandView | null = null
  private partyInfo: PartyInfo | null = null
  /** the head of the player's bed: where they come back */
  private bed: Spawn | null = null
  private playCode: Promise<void> | null = null

  /** the look of the phase the player's block is in (main.ts: the sky) */
  get phaseLook() {
    return this.isle ? stageInfo(this.isle.s).look : undefined
  }

  private horrorSetup() {
    document.body.classList.add('oneblock')
    this.title = new TitleMenu({
      solo: (id, name) => void this.playSolo(id, name),
      party: n => this.way({ create: true, mode: 'oneblock', private: true, party: n, publicName: GAME_TITLE }),
      join: code => {
        const to = parseWorldCode(code)
        if (to) this.way(to)
        return !!to
      },
      quick: () => void this.enter(() => this.quickHorror()),
      options: () => this.optionsScreen.open()
    })
    this.party = new PartyWait({
      start: () => this.network.sendPartyStart(),
      leave: () => {
        this.leaveRoom()
        this.showTitle()
      }
    })
    this.network.onIsland = (v, news) => {
      this.isle = v
      this.horror?.island(v, news)
    }
    this.network.onParty = p => {
      this.partyInfo = p
      this.showParty()
    }
  }

  private way(target: WorldTarget) {
    this.connectTries = 0
    this.grabMouse()
    void this.enter(() => this.joinWorld(target))
  }

  /** the title menu; why: what happened to the world just left */
  private showTitle(why = '') {
    this.stopRetry()
    this.connectTries = 0
    this.failure = ''
    // (?menu: the plain menu, for a device that cannot carry the lobby, and for the test scripts)
    if (!new URLSearchParams(location.search).has('menu')) return void this.openLobby(why)
    this.openMenu(why)
  }

  // ---- the lobby (horror/lobby.ts, fetched when first needed)
  lobby: Lobby | null = null
  private lobbyCode: Promise<Lobby> | null = null
  /** counts the ways into it: one overtaken by a world stops */
  private lobbyRun = 0
  /** the player is in the lobby */
  get inLobby() {
    return !!this.lobby?.isOpen
  }
  private loadLobby() {
    return (this.lobbyCode ??= import('../horror/lobby').then(m => {
      const { world, control, network, terrain } = this
      const to = (target: WorldTarget) => this.enter(() => this.joinWorld(target))
      return (this.lobby = new m.default({
        scene: this.scene!,
        camera: control.camera,
        canvas: this.canvas!,
        terrain,
        world,
        control,
        network,
        audio: control.audio,
        toast: (text, ms) => this.toast(text, ms),
        free: () => this.playing && !this.menuOpen && !this.enterScreen.covers && !control.held,
        menu: () => (this.menuOpen ? this.onPlay() : this.onPause()),
        options: () => this.optionsScreen.open(),
        videos: () => void this.openVideos(),
        solo: (id, name) => void this.playSolo(id, name || `Block ${new Date().toLocaleDateString()}`),
        party: async n => {
          this.leaveLobby()
          this.connectTries = 0
          this.grabMouse()
          await to({ create: true, mode: 'oneblock', private: true, party: n, publicName: GAME_TITLE })
          return this.network.connected ? this.roomCode : ''
        },
        join: code => {
          const target = parseWorldCode(code)
          if (!target) return false
          this.leaveLobby()
          this.way(target)
          return true
        },
        quick: () => {
          this.leaveLobby()
          this.grabMouse()
          void this.enter(() => this.quickHorror())
        }
      }))
    }))
  }

  /** onto the plaza, made on this device (no server is waited for); why: what happened to the world just left */
  private async openLobby(why: string) {
    if (this.inLobby) return
    const run = ++this.lobbyRun
    if (!isMobile) this.control.control.unlock()
    if (!this.bootUp || this.framed) {
      this.enterScreen.show(GAME_TITLE)
      this.endBoot()
    }
    let lobby: Lobby
    try {
      lobby = await this.loadLobby()
    } catch (e) {
      // (its code did not come: the plain menu plays too)
      console.error('[lobby]', e)
      this.lobbyCode = null
      if (run === this.lobbyRun) this.openMenu(why)
      return
    }
    if (run !== this.lobbyRun || this.playing || this.entering || this.joining) return
    this.world.stop()
    this.terrain.newWorld(0.5, [], false, GEN_LOBBY)
    this.world.goLocal(NO_PLOT, [])
    this.waypoints.set([])
    this.network.remotePlayers.viewRange = 0
    this.applyDistance()
    lobby.open()
    this.enterWorld(lobby.spawn, lobby.spawn, GAME_TITLE, true)
    const c = this.control
    c.face(0)
    c.voidSpot = lobby.spawn
    c.voidY = 36
    c.voidHarm = 0
    this.roomName = ''
    this.refreshRoomButtons()
    if (why) this.whenIn(() => setTimeout(() => this.inLobby && this.toast(why, 5000), 500))
    // (the game's own code, while the player walks about)
    this.whenIn(() => void this.loadPlay())
  }
  /** off the plaza, on the way into a world */
  private leaveLobby() {
    this.lobbyRun++
    // (the lobby is the only place of this game made here, with no room)
    if (HORROR && this.world.local) this.leaveRoom()
  }

  private openMenu(why: string) {
    this.enterScreen.hide()
    this.title?.open(why)
    if (!isMobile) this.control.control.unlock()
    this.endBoot()
    boxity.screen('menu')
    void this.loadPlay()
  }

  /** the code of what is on the screen in play, fetched while the menu is up */
  private loadPlay() {
    return (this.playCode ??= import('../horror/play').then(
      m => {
        const { world, control, network } = this
        this.horror = new m.default({
          scene: this.scene!,
          world,
          control,
          network,
          audio: control.audio,
          toast: (text, ms, urgent) => this.toast(text, ms, urgent),
          free: () => this.playing && !this.menuOpen && !this.enterScreen.covers && !this.party?.isOpen && !control.survival.dead,
          opened: () => {
            boxity.screen('panel')
            if (!isMobile) control.control.unlock()
          },
          closed: () => {
            if (this.playing && !isMobile && !control.survival.dead) control.control.lock()
          },
          anyOpen: () => this.anyScreenOpen(),
          // (nothing to ask for where no game server is known: a local page)
          videos: () => void (HOSTING_ID || !this.solo ? this.loadVideos().then(v => v.deliver()).catch(() => undefined) : undefined),
          watch: el => this.watchScreen(el),
          bed: (x, y, z) => (this.bed = { x, y, z }),
          bag: this.inventoryScreen
        })
        if (world.horror) this.horror.start(this.isle)
      },
      e => {
        this.playCode = null
        console.error('[horror]', e)
      }
    ))
  }

  /** a horror world is in: its rules in the browser */
  private beginHorror(w: Welcome | null) {
    const c = this.control
    this.world.horror = true
    this.isle = w?.isle ?? this.isle
    this.bed = w?.bed ?? null
    c.voidY = VOID_Y
    c.voidHarm = VOID_HARM
    c.quick = HORROR_QUICK
    c.onVoid = () => this.network.sendIsleRecover()
    c.audio.setDread(0.1)
    if (this.horror) this.horror.start(this.isle)
    else void this.loadPlay()
  }
  private endHorror() {
    if (!HORROR) return
    const c = this.control
    this.horror?.stop()
    this.party?.hide()
    this.partyInfo = null
    this.isle = null
    this.bed = null
    this.world.horror = false
    c.voidY = -64
    c.voidHarm = 4
    c.quick = 1
    c.onVoid = null
    c.held = false
    c.audio.setDread(-1)
  }

  /** the party's screen: up until everyone is in (or its maker starts without the rest) */
  private showParty() {
    const p = this.partyInfo
    if (!this.party || !p) return
    if (!p.started && this.network.connected) {
      this.party.show(p, this.roomCode)
      if (!isMobile) this.control.control.unlock()
      return
    }
    if (!this.party.isOpen) return
    this.party.hide()
    if (!this.enterScreen.open) this.control.held = false
    this.grabMouse()
  }

  /** a world open to everyone: the one with the player's block first */
  private async quickHorror(): Promise<WayEnd> {
    const full: string[] = []
    for (let attempt = 0; attempt < 3; attempt++) {
      let pick: QuickPick
      try {
        pick = await quickPlayOneBlock(full, '', await boxity.guestKey())
      } catch {
        this.fail('Could not reach the server.', true)
        return 'failed'
      }
      const r = await this.joinWorld(pick.worldId ? { worldId: pick.worldId } : { create: true, mode: 'oneblock', publicName: GAME_TITLE }, { quick: true })
      if (r !== 'full') return r
      if (pick.worldId) full.push(pick.worldId)
    }
    this.fail('Every world filled up just now.', true)
    return 'failed'
  }

  /** the way in failed, or the connection was lost: back into a world that was played, a few times; else the menu says why */
  private horrorFailed(lost = false) {
    if ((lost || this.connectTries) && this.failureRetry && this.connectTries < BACK_TRIES) {
      this.stopRetry()
      this.enterScreen.show(GAME_TITLE)
      this.enterScreen.step('Connection lost. Trying again...')
      const why = this.failure
      this.connectTimer = setTimeout(() => {
        this.connectTimer = null
        if (this.playing) return
        this.failure = why
        void this.enter(this.localWay)
      }, retryPause(this.connectTries++))
      return
    }
    this.showTitle(this.failure || 'Could not join that world.')
  }

  /** the way into a room now (tried again after a failure) */
  private localWay: () => Promise<WayEnd> = this.publicWay
  /** what the bar says while there is no room: one calm line, whatever the way in is at */
  private waitLine = WAIT_JOIN
  private connectTimer: ReturnType<typeof setTimeout> | null = null
  private connectTries = 0
  private stopRetry() {
    if (this.connectTimer) clearTimeout(this.connectTimer)
    this.connectTimer = null
  }
  /**
   * The way in failed: the server's trouble (or no internet) is tried again by itself, soon, while the player walks
   * on and builds: a server that slept is joined within seconds of being up (retryPause; the pauses grew to 30 s
   * before, and a countdown looked as if there was something to wait for: the user, 2026-12-28). Anything else (a
   * friend's room gone, full, a wrong code) leads into a room open to everyone, which says why. lost: the
   * connection to a room dropped
   */
  private localFailed(lost = false) {
    if (HORROR) return this.horrorFailed(lost)
    if (!this.failureRetry && this.localWay !== this.publicWay) {
      const why = this.failure || 'Could not join that map.'
      // (the player stays where they are)
      this.wayRun++
      this.entering = this.joining = false
      this.playPublic(`${why} You are in another one.`)
      return
    }
    this.stopRetry()
    this.enterScreen.waitRoom = null
    if (lost) this.waitLine = WAIT_LOST
    this.isleBar.setStatus(this.waitLine, lost)
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null
      if (this.world.local) void this.enter(this.localWay)
    }, retryPause(this.connectTries++))
  }
  /** a public room: the busiest with a free seat (or a new one) */
  private async joinPublic() {
    this.say('Finding a map...')
    return this.quickPlay()
  }

  /** the room played now: its code, for the link to send friends ('' : none) */
  private roomCode = ''
  /** the Invite panel (ui/friends: loaded when it first opens) */
  private friendsUi: Promise<typeof import('./friends')> | null = null
  private loadFriendsUi() {
    return (this.friendsUi ??= import('./friends').catch(e => {
      this.friendsUi = null
      throw e
    }))
  }

  /** options or the free items are open over the bag: the mouse stays free until they close */
  private overBag = false
  private backToGame() {
    if (!this.playing || this.menuOpen) return
    if (!isMobile && !this.inLobby && !this.control.survival.dead) this.control.control.lock()
    boxity.screen('gameplay')
  }
  /** under the bag: the free items, the options and the way out (Boxity's menu has none of these) */
  private videoBtn: HTMLButtonElement | null = null
  private bagMenu() {
    const add = (text: string, cls: string, run: () => void) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = cls
      b.textContent = text
      b.addEventListener('click', run)
      this.inventoryScreen.menu.append(b)
      return b
    }
    const over = (open: () => void) => {
      this.overBag = true
      this.closeScreens()
      open()
    }
    this.videoBtn = add('FREE ITEMS', 'free', () =>
      over(() => {
        this.overBag = false
        void this.openVideos()
      })
    )
    add('OPTIONS', '', () => over(() => this.optionsScreen.open()))
    add('LEAVE', 'out', () => {
      this.overBag = true
      this.closeScreens()
      this.overBag = false
      void this.exitSolo()
    })
  }
  /** the items for videos (horror/videos.ts: loaded when first asked for) */
  private videos: Videos | null = null
  private videosCode: Promise<Videos> | null = null
  private loadVideos() {
    return (this.videosCode ??= import('../horror/videos').then(
      m =>
        (this.videos = new m.default({
          toast: (text, ms) => this.toast(text, ms),
          inWorld: () => this.playing && this.world.horror && !this.inLobby && !this.control.survival.dead,
          solo: () => !!this.solo,
          give: owed => this.network.sendVideos(owed),
          opened: () => {
            boxity.screen('panel')
            if (!isMobile) this.control.control.unlock()
          },
          closed: () => this.backToGame(),
          calm: () => this.playing && !this.menuOpen && !this.anyScreenOpen() && !!this.horror?.calm(),
          touch: () => isMobile
        })),
      e => {
        this.videosCode = null
        throw e
      }
    ))
  }
  private async openVideos() {
    try {
      ;(await this.loadVideos()).open()
    } catch {
      this.toast('The list did not load: check your internet and try again')
      this.backToGame()
    }
  }

  private visitPanel: VisitPanel | null = null
  /** Visit (G): who is in this server, those who have played the longest first, and the way to their islands */
  private async openVisit() {
    if (!this.playing || !this.world.isles || this.network.solo) return
    if (this.world.local) return this.waitToast('the other islands open in a moment')
    let ui: Awaited<ReturnType<typeof this.loadFriendsUi>>
    try {
      ui = await this.loadFriendsUi()
    } catch {
      this.toast('The list did not load: check your internet and try again')
      return
    }
    // (the way there may have taken a while)
    if (!this.playing || this.world.local || this.menuOpen || this.anyScreenOpen()) return
    this.visitPanel ??= new ui.VisitPanel({
      ask: () => this.network.askVisits(),
      me: () => this.network.room?.sessionId ?? '',
      at: () => plotAt(Math.floor(this.control.body.x), Math.floor(this.control.body.z)),
      go: r => this.visit(r),
      onClose: () => {
        if (this.playing && !this.menuOpen && !isMobile) this.control.control.lock()
        if (this.playing && !this.menuOpen) boxity.screen('gameplay')
      }
    })
    this.network.onVisits ??= list => this.visitPanel?.show(list)
    this.visitPanel.open()
    this.control.mining = false
    if (!isMobile) this.control.control.unlock()
    boxity.screen('panel')
  }
  /** to a player's island: in by their gate, as they come in themselves */
  private visit(r: VisitRow) {
    if (!this.playing || this.world.local || r.plot < 0 || r.plot >= PLOTS.length) return
    const spot = plotSpawn(r.plot)
    this.goTo(spot.x, spot.y, spot.z, plotYaw(r.plot), r.plot !== this.world.plot ? `${r.name}'s island: look around! Only they can build here` : '')
  }

  /** the busy panel: tries again every 10 s on its own, Retry tries now */
  private showBusy(target: WorldTarget, worldId: string) {
    this.enterScreen.waitRoom = null
    this.busyTarget = target
    this.busyAt = performance.now()
    this.busyEl.querySelector('.busy-world')!.textContent = worldId ? `World ${worldId}` : ''
    this.busyEl.classList.remove('hidden')
    boxity.screen('panel')
    // (over the boot screen it would not show)
    this.endBoot()
    if (this.busyTimer) return
    this.busyTimer = setInterval(() => {
      if (!this.busyTarget) return
      const left = Math.max(0, 10 - Math.floor((performance.now() - this.busyAt) / 1000))
      this.busyEl.querySelector('.busy-next')!.textContent = this.joining ? 'Trying...' : `Next try in ${left} s`
      ;(this.busyEl.querySelector('.busy-retry') as HTMLButtonElement).disabled = this.joining
      if (left === 0 && !this.joining) void this.joinWorld(this.busyTarget, { fromPanel: true })
    }, 250)
  }

  private hideBusy() {
    this.busyTarget = null
    if (this.busyTimer) clearInterval(this.busyTimer)
    this.busyTimer = null
    this.busyEl.classList.add('hidden')
  }

  /** the pause menu for the map played: Leave in a room, Save and Exit in single player, the map's name */
  private refreshRoomButtons() {
    if (this.exitBtn) {
      this.exitBtn.textContent = this.solo ? 'Save and Exit' : 'Leave'
      this.exitBtn.classList.toggle('hidden', !this.solo && (!HORROR || this.inLobby))
    }
    if (this.roomEl && this.roomEl.textContent !== this.roomName) this.roomEl.textContent = this.roomName
  }

  // ------------------------------------------------------------ screens

  openInventory(size: 2 | 3) {
    if (!this.playing || this.inLobby) return
    this.videoBtn?.classList.toggle('hidden', !this.world.horror || !boxity.adsAvailable())
    this.inventoryScreen.open(size)
    boxity.screen('panel')
    !isMobile && this.control.control.unlock()
  }

  /** there is someone to chat with, and the chat is this page's to show */
  private chatOn() {
    return this.network.connected && !this.network.solo && options.get().chat && this.ownChat()
  }
  /** the game's own chat box: only outside Boxity (embedded, Boxity draws the chat over the game) */
  private ownChat() {
    return !boxity.isEmbedded()
  }

  /** the world chat's input (outside Boxity; Options > Chat Settings can hide the chat) */
  openChat() {
    if (!this.playing || this.anyScreenOpen() || this.control.survival.dead || !this.ownChat()) return
    if (!this.network.connected || this.network.solo) {
      this.toast('Chat is for maps with other players')
      return
    }
    if (!options.get().chat) {
      this.toast('Chat is hidden (Options > Chat Settings)')
      return
    }
    this.chat.open()
    !isMobile && this.control.control.unlock()
  }

  /** an inventory-like screen is open (the game is not paused) */
  anyScreenOpen() {
    return (
      this.chat.isOpen ||
      this.signEditor.isOpen ||
      this.inventoryScreen.isOpen ||
      this.backpackScreen.isOpen ||
      this.chestScreen.isOpen ||
      this.machineScreen.isOpen ||
      this.funnelScreen.isOpen ||
      this.overBag ||
      !!this.videos?.isOpen ||
      !!this.horror?.isOpen ||
      !!this.visitPanel?.isOpen
    )
  }

  closeScreens() {
    this.chat.close(false)
    this.signEditor.close(false)
    this.inventoryScreen.close()
    this.backpackScreen.close()
    this.chestScreen.close()
    this.machineScreen.close()
    this.funnelScreen.close()
    this.horror?.close()
    this.videos?.close()
    this.visitPanel?.hide()
  }

  /** a short message above the hotbar */
  toast(text: string, ms = 2800, urgent = false) {
    this.toastText = text
    this.toastUntil = performance.now() + ms
    this.toastUrgent = urgent
    // a hint never lies over an open inventory / chest screen (it did, the user 2026-12-16): it waits for
    // the screen to close (screenToast)
    if (!urgent && this.invScreenOpen) return
    this.showToast(ms)
  }
  private showToast(ms: number) {
    this.toastEl.textContent = this.toastText
    this.toastEl.classList.add('show')
    this.toastTimer && clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), ms)
  }
  /** the message last asked for: its text, when its time is up, and whether it may lie over a screen */
  private toastText = ''
  private toastUntil = 0
  private toastUrgent = false
  /** an inventory / chest / machine screen is open */
  private invScreenOpen = false
  /**
   * An inventory / chest / machine screen opened or closed (only then, never per frame): a hint showing
   * hides under it, and when the screen closes it comes back for the rest of its time (2 s at least).
   * The idle warning stays over the screen.
   */
  private screenToast(open: boolean) {
    this.invScreenOpen = open
    if (this.toastUrgent) return
    if (open) {
      this.toastEl.classList.remove('show')
      return
    }
    const left = this.toastUntil - performance.now()
    if (left > 0 && this.toastText) this.showToast(Math.max(2000, left))
  }

  /** a creative world is starting: say how to fly once the game is on (until the player has flown once) */
  private flyHintDue = false
  private dueFlyHint() {
    this.flyHintDue = this.world.creative && !hasFlown()
  }

  /** The local player died: own death UI in the centre, Boxity countdown on Respawn. */
  onDie() {
    this.closeScreens()
    // mod-style: a waypoint where you died, so you can find your things
    const b = this.control.body
    this.waypoints.setDeath(b.x, b.y, b.z)
    this.crossHair.classList.add('hidden')
    this.world.died(true)
    this.hud.showDeath()
    if (this.world.horror && boxity.adsAvailable()) void this.loadVideos().then(v => { if (this.hud.deathOpen) void v.died(this.hud.death, this.hud.reviveButton, () => this.backWhereFell()) }).catch(() => undefined)
    !isMobile && this.control.control.unlock()
  }

  onRespawn() {
    // the room's spawn (the server picks it: network.onSpawnSpot)
    let at = this.spawn
    // the horror: in their bed, if it still stands
    const bed = this.world.horror ? this.bed : null
    if (bed && isBed(this.terrain.getBlock(bed.x, bed.y, bed.z))) at = { x: bed.x + 0.5, y: bed.y + 0.6, z: bed.z + 0.5 }
    this.videos?.respawned()
    this.control.respawn(at.x, at.y, at.z)
    this.world.died(false)
    this.crossHair.classList.remove('hidden')
    !isMobile && this.control.control.lock()
  }

  /** revived (horror/videos.ts): where they last stood, if it is still there, else as after Respawn */
  private backWhereFell() {
    if (!this.playing || !this.hud.deathOpen) return false
    this.hud.hideDeath()
    const s = this.control.stood
    const y = Math.floor(s.y - 0.05)
    const there = s.y >= 0 && this.terrain.getBlock(Math.floor(s.x), y, Math.floor(s.z)) > 0
    const at = there ? s : this.spawn
    this.control.respawn(at.x, at.y, at.z)
    this.world.died(false, at)
    this.crossHair.classList.remove('hidden')
    !isMobile && this.control.control.lock()
    return true
  }

  /**
   * The name tag in the pause menu (from onUserChanged): the Bloxity account's
   * name and picture, or the guest name with a GUEST mark. There is no Log in / Log out: the game
   * plays as whoever is signed in to Bloxity, else as a guest.
   */
  private renderPlayer(user: LegionUser | null) {
    const guest = user ? null : boxity.getGuest()
    const name = user ? user.displayName || user.username : boxity.guestName()
    const pfp = user ? user.pfp : guest?.pfp
    this.badge?.classList.remove('hidden')
    this.badge?.classList.toggle('guest', !user)
    this.badgeName && (this.badgeName.textContent = name)
    if (this.badgePfp) {
      this.badgePfp.src = pfp || ''
      this.badgePfp.classList.toggle('hidden', !pfp)
    }
    // no picture: the name's first letter in its place
    const initial = this.badge?.querySelector<HTMLElement>('#player-initial')
    if (initial) {
      initial.textContent = (name.replace(/^guest\s*/i, '')[0] || name[0] || '?').toUpperCase()
      initial.classList.toggle('hidden', !!pfp)
    }

    if (user) {
      void boxity.getGemsBalance().then(gems => {
        if (!this.badgeGems) return
        this.badgeGems.textContent = `${gems.toLocaleString()} gems`
        this.badgeGems.classList.remove('hidden')
      })
    } else {
      this.badgeGems?.classList.add('hidden')
    }
  }

  onPlay = () => {
    if (!this.control.active) return
    // creative: how to fly, a moment after the game starts (players never found the double tap)
    if (this.flyHintDue) {
      this.flyHintDue = false
      const tell = () => {
        if (!this.playing || this.menuOpen || !this.world.creative || this.control.flying) return
        // (after the line showing now)
        const left = this.toastUntil - performance.now()
        if (left > 0) return void setTimeout(tell, left + 400)
        this.toast(document.body.classList.contains('mobile') ? 'To fly: tap Fly (or double-tap Jump)' : 'To fly: press Space twice quickly', 7000)
      }
      setTimeout(tell, 1200)
    }
    this.chat.setShown(this.chatOn())
    if (isMobile) {
      this.joystick.init()
      this.joystick.setVisible(true)
    }
    this.menu?.classList.add('hidden')
    this.crossHair.classList.remove('hidden')
    this.hotbar.setVisible(true)
    this.hud.setVisible(true)
    this.isleBar.setSolo(this.network.solo)
    this.isleBar.set(this.world.isles)
    this.menuOpen = false
    this.control.paused = false
    if (!this.playing) {
      this.playing = true
      this.connectTries = 0
      quality.playStarted()
      boxity.gameplayStart()
    }
    // in a map: the boot screen goes (the entering screen under it carries on)
    this.endBoot()
    this.refreshRoomButtons()
    if (!this.anyScreenOpen()) boxity.screen('gameplay')
  }

  onPause = () => {
    // in Boxity its own menu is the pause menu; the lobby goes on under it
    const boxitys = boxity.showMenu()
    if (boxitys && this.inLobby) return
    this.menuOpen = true
    // (a hint showing would lie over the menu's buttons; it is not brought back after)
    this.toastEl.classList.remove('show')
    this.toastUntil = 0
    this.menu?.classList.toggle('hidden', boxitys)
    this.crossHair.classList.add('hidden')
    // the island / Invite bar would lie over the menu's title (and, held upright, Boxity's badge); back on Resume
    this.isleBar.set(false)
    // (the map keeps running while the menu is open) single player: saved now, with a picture now and then
    // (in a task of its own: the menu shows first)
    const solo = this.solo
    if (solo)
      setTimeout(() => {
        if (this.solo !== solo || this.leaving) return
        if (this.menuOpen && performance.now() - solo.pictureAt > PICTURE_MS) this.takePicture()
        void solo.save()
      }, 60)
    boxity.screen('menu')
    if (boxitys) this.toast('Click the game to go on', 6000)
  }

  /** out of the map, or of the way into one: the world stopped, the play screens away */
  leaveRoom = () => {
    this.wayRun++
    this.home.keep()
    this.home.watch(NO_PLOT, null)
    this.shift = null
    this.entering = this.joining = false
    this.stopRetry()
    this.hideBusy()
    this.world.local = false
    this.lobby?.close()
    this.isleBar.setStatus('')
    this.enterScreen.hide()
    this.onceIn.length = 0
    this.closeScreens()
    this.chat.setShown(false)
    this.menuOpen = true
    this.labels.setShown(false)
    this.hud.hideDeath()
    this.network.leave()
    this.solo?.close()
    this.solo = null
    this.control.active = false
    this.endHorror()
    this.world.stop()
    this.terrain.stop()
    this.playing = false
    this.going.on = false
    this.menu?.classList.add('hidden')
    this.isleBar.set(false)
    this.roomCode = ''
    this.roomName = ''
    this.hotbar.setVisible(false)
    this.joystick.setVisible(false)
    this.hud.setVisible(false)
    this.crossHair.classList.add('hidden')
    this.refreshRoomButtons()
    boxity.gameplayEnd()
  }

  update = () => {
    this.fps.update()
    if (this.going.on) this.checkGoing()
    else if (this.shift) this.checkShift()
    if (this.party?.isOpen) this.control.held = true
    this.home.update(performance.now())
    // the effects list, four times a second (the DOM changes only when a second ticks)
    if (++this.effectsTimer >= 15) {
      this.effectsTimer = 0
      this.hud.setEffects(shownEffects(this.control.inventory.effects, this.world.time), this.playing)
    }
    this.hud.setAir(this.control.air / 15)
    // the attack indicator, in 16 steps (the DOM changes only when a step does)
    const step = this.playing ? Math.floor(this.control.attackCharge * 16) : 16
    if (step !== this.chargeShown) {
      this.chargeShown = step
      this.chargeEl.classList.toggle('hidden', step >= 16)
      ;(this.chargeEl.firstElementChild as HTMLElement).style.width = `${(step / 16) * 100}%`
    }
    // a screen opened over a drawn bow / raised shield / meal: it stops
    if (this.control.using && (!this.playing || this.anyScreenOpen() || this.menuOpen)) this.control.cancelUse()
    if (!this.playing) return
    const b = this.control.body
    const free = !this.menuOpen && !this.anyScreenOpen() && !this.hud.deathOpen
    this.labels.setShown(free)
    this.labels.update(b.x, b.y, b.z)
    // the bar's button says where it goes (a compare a frame; the DOM changes only at the edge)
    const on = this.world.isles ? plotAt(Math.floor(b.x), Math.floor(b.z)) : NO_PLOT
    const home = on >= 0 && (this.world.plot === ANY_PLOT || on === this.world.plot)
    if (home) this.homeSlot = on
    this.isleBar.setHome(home)
    this.isleBar.setBoating(this.world.boating)
  }
}
