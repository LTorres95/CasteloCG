import * as THREE from 'three';

// Sons do jogo, no mesmo formato do exemplo de áudio do repositório
// (examples/exampleAudio.js): um AudioListener preso à câmera ("os ouvidos"
// do jogador) e um AudioLoader que carrega cada arquivo e configura o som.
// O AudioLoader usa o DefaultLoadingManager, então os sons entram na barra
// da tela de carregamento.
export class SoundSystem {
    constructor(camera) {
        this.listener = new THREE.AudioListener();
        camera.add(this.listener);

        this.loader = new THREE.AudioLoader();

        // Sons cadastrados por nome: arquivo carregado e configuração.
        this.sounds = {};

        // Música de fundo: começa ligada e é alternada pela tecla Q.
        this.musicName = null;
        this.musicOn = true;
        this.started = false;
    }

    // Carrega um arquivo e cadastra o som com um nome.
    //   volume:     de 0 a 1
    //   loop:       repete sem parar (música)
    //   positional: o som sai de um objeto da cena e fica mais baixo de longe
    //   music:      marca este som como a música de fundo
    load(name, file, { volume = 0.5, loop = false, positional = false, music = false } = {}) {
        const entry = { buffer: null, volume, loop, positional, audio: null };
        this.sounds[name] = entry;
        if (music) this.musicName = name;

        this.loader.load(file, buffer => {
            entry.buffer = buffer;

            // Sons comuns usam sempre o mesmo objeto Audio, como no exemplo.
            // Sons posicionais criam um PositionalAudio a cada vez (playAt).
            if (!positional) {
                entry.audio = new THREE.Audio(this.listener);
                entry.audio.setBuffer(buffer);
                entry.audio.setLoop(loop);
                entry.audio.setVolume(volume);
            }

            // A música pode terminar de carregar depois do START.
            if (music && this.started && this.musicOn) entry.audio.play();
        });
    }

    // Chamado no clique do START: o navegador só libera o áudio depois de
    // uma ação do usuário, então é aqui que o contexto de áudio é retomado.
    start() {
        this.started = true;
        this.listener.context.resume();

        if (this.musicOn) this.play(this.musicName);
    }

    // Toca um som comum. Se ele já estiver tocando, recomeça do início
    // (por exemplo, dois disparos seguidos).
    play(name) {
        const entry = this.sounds[name];
        if (!entry || !entry.audio) return;

        if (entry.audio.isPlaying) entry.audio.stop();
        entry.audio.play();
    }

    // Toca um som posicional saindo de "object" (um fantasma, uma porta...).
    // Cada chamada cria seu próprio PositionalAudio, para sons simultâneos
    // não se cortarem, e ele é removido quando termina.
    playAt(name, object) {
        const entry = this.sounds[name];
        if (!entry || !entry.buffer) return;

        const audio = new THREE.PositionalAudio(this.listener);
        audio.setBuffer(entry.buffer);
        audio.setVolume(entry.volume);
        audio.setRefDistance(8);          // até essa distância o volume é o total

        audio.onEnded = () => {
            audio.isPlaying = false;
            audio.removeFromParent();
            audio.disconnect();
        };

        object.add(audio);
        audio.play();
    }

    // Liga ou desliga a música de fundo (tecla Q).
    toggleMusic() {
        this.musicOn = !this.musicOn;

        const music = this.sounds[this.musicName];
        if (!music || !music.audio) return;

        if (this.musicOn) {
            music.audio.play();
        } else {
            music.audio.pause();
        }
    }
}
