# 🎙️ Audio Recorder

Gravador de áudio para **Meet / WhatsApp / Sistema** com captura simultânea de **áudio do sistema** e **microfone**, visualização em tempo real (dois cards de barras) e exportação em **MP3, WAV ou OPUS**.

Funciona em **Linux** (PulseAudio / PipeWire) e **Windows** (DirectShow), com interface web local em `http://localhost:3131`.

---

## Índice

- [Funcionalidades](#funcionalidades)
- [Requisitos](#requisitos)
- [Instalação no Linux](#instalação-no-linux)
- [Instalação no Windows](#instalação-no-windows)
- [Uso](#uso)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Solução de problemas](#solução-de-problemas)
- [Desinstalação](#desinstalação)

---

## Funcionalidades

- ✅ Gravação simultânea de **áudio do sistema + microfone** (mixagem via `ffmpeg`)
- ✅ Formatos **MP3 (192k)**, **WAV** e **OPUS (128k)**
- ✅ Visualização em tempo real com **dois cards de barras** (sistema e microfone), medidor de nível e peak hold
- ✅ Timer de gravação e status ao vivo
- ✅ Escolha de pasta de destino com navegador integrado
- ✅ Persistência da última pasta escolhida (`localStorage`)
- ✅ Detecção automática de **OBSBOT** como microfone padrão
- ✅ Interface responsiva (mobile / tablet / desktop)
- ✅ Cross-platform: Linux e Windows
- ✅ No Windows: instalação como **serviço** (auto-start no boot)

---

## Requisitos

| | Linux | Windows |
|---|---|---|
| **Node.js** | 18+ | 18+ (ou portátil via `prepare.ps1`) |
| **FFmpeg** | no `PATH` (`sudo apt install ffmpeg`) | portátil em `ffmpeg\ffmpeg.exe` |
| **Áudio do sistema** | fonte `system_audio` (PipeWire) ou `.monitor` | Stereo Mix ou VB-Cable |
| **Navegador** | Chrome / Chromium (recomendado) | Chrome / Edge (recomendado) |
| **Gerenciador de áudio** | PulseAudio ou PipeWire | DirectShow (nativo) |

---

## Instalação no Linux

### 1. Dependências do sistema

```bash
# Node.js 18+ (se ainda não tiver)
# Debian/Ubuntu:
sudo apt install nodejs npm ffmpeg

# Fedora:
sudo dnf install nodejs npm ffmpeg

# Arch:
sudo pacman -S nodejs npm ffmpeg
```

Verifique:

```bash
node --version   # >= 18
ffmpeg -version
pactl --version
```

### 2. Instalar dependências do projeto e rodar

```bash
cd audio-rec
npm install
npm start
```

O servidor sobe em `http://localhost:3131` e abre o navegador automaticamente.

### 3. Configurar a fonte de áudio do sistema (visualização no navegador)

> **Por que isso é necessário?**
> O Chrome/Chromium no Linux **não expõe** os monitores do PulseAudio/PipeWire como `audioinput`. Para o card **Áudio do Sistema** da visualização funcionar, você precisa criar uma fonte remapeada que o Chrome enxergue como microfone comum. **A gravação em si (ffmpeg) continua usando o `.monitor` original** — essa fonte extra serve apenas para a visualização.

#### 3.1. Descubra o nome do monitor atual

```bash
pactl list short sources | grep monitor
```

Exemplo de saída:

```
57  alsa_output.pci-0000_07_00.6.analog-stereo.monitor  PipeWire  s32le 2ch 48000Hz  RUNNING
```

O nome é o **segundo campo** (ex.: `alsa_output.pci-0000_07_00.6.analog-stereo.monitor`).

#### 3.2. Crie a fonte virtual em runtime

```bash
pactl load-module module-remap-source \
  master=alsa_output.pci-0000_07_00.6.analog-stereo.monitor \
  source_name=system_audio \
  source_properties=device.description=SystemAudio
```

Confirme:

```bash
pactl list short sources | grep system_audio
```

Deve aparecer uma linha com `system_audio`.

#### 3.3. Persistir entre reinicializações

**Se você usa PipeWire** (verifique com `pactl info | grep "Server Name"`):

```bash
mkdir -p ~/.config/pipewire/pipewire-pulse.conf.d

cat > ~/.config/pipewire/pipewire-pulse.conf.d/50-system-audio.conf <<'EOF'
pulse.cmd = [
  {
    cmd = "load-module"
    args = "module-remap-source master=alsa_output.pci-0000_07_00.6.analog-stereo.monitor source_name=system_audio source_properties=device.description=SystemAudio"
    flags = [ ]
  }
]
EOF

systemctl --user restart pipewire-pulse
```

**Se você usa PulseAudio clássico:**

```bash
cat > ~/.config/pulse/default.pa <<'EOF'
.include /etc/pulse/default.pa

load-module module-remap-source \
  master=alsa_output.pci-0000_07_00.6.analog-stereo.monitor \
  source_name=system_audio \
  source_properties=device.description=SystemAudio
EOF

pulseaudio -k && pulseaudio --start
```

> ⚠️ O `master=` está **hardcoded**. Se você trocar a saída de áudio padrão (fone USB, Bluetooth, HDMI), o nome do monitor muda — atualize o arquivo ou recrie a fonte manualmente.

#### 3.4. Confirmar no navegador

Recarregue `http://localhost:3131` e abra o DevTools (F12 → Console):

```js
(await navigator.mediaDevices.enumerateDevices())
  .filter(d => d.kind === "audioinput")
  .forEach(d => console.log(d.label));
```

Você deve ver `SystemAudio` na lista.

### 4. Rodar como serviço (systemd) — auto-start no boot

Para o app subir automaticamente ao ligar o PC (sem precisar rodar `npm start`), configure um **serviço systemd de usuário**. Isso preserva o acesso ao áudio (PipeWire/PulseAudio do seu usuário) e ao `localStorage` do navegador.

#### 4.1. Descubra o caminho absoluto do `node`

```bash
which node
# ex.: /usr/bin/node
# ou, se usa nvm: /home/usuario/.nvm/versions/node/v22.11.0/bin/node
```

Guarde esse caminho — vai no `ExecStart`.

> ⚠️ **Se você usa `nvm` / `fnm` / `asdf`**: o `ExecStart` precisa do caminho completo do `node` da versão ativa. Não use `node` "puro" no `ExecStart` — o systemd não carrega o `.bashrc`/`.zshrc` e não encontra o `node` do nvm.

#### 4.2. Crie o unit file

```bash
mkdir -p ~/.config/systemd/user

cat > ~/.config/systemd/user/audio-recorder.service <<EOF
[Unit]
Description=Audio Recorder (local web app)
After=pipewire-pulse.service pulseaudio.service
Wants=pipewire-pulse.service

[Service]
Type=simple
WorkingDirectory=$HOME/audio-rec
ExecStart=$(which node) server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
```

Ajuste o `WorkingDirectory` para o caminho real do projeto. O `After=` é uma **dependência fraca** — se `pipewire-pulse.service` não existir (sistema com PulseAudio clássico), o systemd apenas avisa e continua; o `pulseaudio.service` é tentado como alternativa.

#### 4.3. Recarregue e ative

```bash
systemctl --user daemon-reload
systemctl --user enable --now audio-recorder
```

`enable` registra o serviço em `default.target` (sobe no **login** do usuário). `--now` inicia imediatamente.

#### 4.4. Iniciar no **boot** (não só no login)

Por padrão, serviços `--user` só sobem depois que o usuário faz login. Para subir já no boot (como um serviço de sistema), habilite o **linger**:

```bash
loginctl enable-linger $USER
```

Sem linger:
- Serviço sobe quando o usuário loga → se ninguém logar, o servidor não sobe.

Com linger:
- Serviço sobe no boot, independente de login → a interface fica acessível em `http://localhost:3131` assim que o sistema terminar de iniciar.

Para desabilitar:

```bash
loginctl disable-linger $USER
```

#### 4.5. Verificar

```bash
systemctl --user status audio-recorder
# Active: active (running)

# Logs em tempo real
journalctl --user -u audio-recorder -f

# Testar a API
curl http://localhost:3131/api/devices
```

#### 4.6. Gerenciar o serviço

```bash
# Parar
systemctl --user stop audio-recorder

# Iniciar
systemctl --user start audio-recorder

# Reiniciar (após alterar arquivos)
systemctl --user restart audio-recorder

# Desabilitar auto-start
systemctl --user disable audio-recorder

# Ver logs
journalctl --user -u audio-recorder -n 100 --no-pager
```

> **Navegador no boot**: assim como no Windows, o `open("http://localhost:3131")` do `server.js` pode falhar quando o serviço sobe antes do desktop (o `xdg-open` precisa de `$DISPLAY` ou `$WAYLAND_DISPLAY`). O `.catch(() => {})` engole o erro — o servidor sobe, mas o navegador **não** abre sozinho. O usuário precisa abrir `http://localhost:3131` manualmente (ou você cria um atalho no `~/.config/autostart/`).
>
> **Atalho de autostart do navegador (opcional)** — abre o Chrome/Chromium na URL quando o usuário loga:
>
> ```bash
> mkdir -p ~/.config/autostart
> cat > ~/.config/autostart/audio-recorder-browser.desktop <<'EOF'
> [Desktop Entry]
> Type=Application
> Name=Audio Recorder (browser)
> Exec=xdg-open http://localhost:3131
> X-GNOME-Autostart-enabled=true
> EOF
> ```

#### 4.7. Desinstalar o serviço

```bash
systemctl --user disable --now audio-recorder
rm ~/.config/systemd/user/audio-recorder.service
systemctl --user daemon-reload

# (Opcional) desabilitar linger
loginctl disable-linger $USER
```
---

## Instalação no Windows

O fluxo tem duas etapas: **preparar o pacote** (uma vez, na máquina de dev) e **instalar na máquina de destino**.

### 1. Preparar o pacote (máquina de dev)

> Faça isso **uma vez** na máquina onde você tem o código-fonte. O resultado é uma pasta autocontida (`node\`, `ffmpeg\`, `node_modules\`) que pode ser copiada para qualquer Windows.

Abra o PowerShell na pasta do projeto e execute:

```powershell
cd C:\caminho\para\audio-rec
powershell -ExecutionPolicy Bypass -File .\prepare.ps1
```

O script vai:

1. Baixar o **Node.js portátil** (`.zip`) e extrair `node.exe` → `node\`
2. Baixar o **FFmpeg** e extrair `ffmpeg.exe` → `ffmpeg\`
3. Rodar `npm install` (inclui `node-windows`)

**Verifique:**

```powershell
Test-Path .\node\node.exe            # True
Test-Path .\ffmpeg\ffmpeg.exe        # True
Test-Path .\node_modules\node-windows # True
```

> ⚠️ **Codificação dos scripts `.ps1`**
> O PowerShell 5.1 lê arquivos `.ps1` como ANSI/Windows-1252 se não houver BOM. Se seus scripts têm acentos (UTF-8), vão virar lixo (`nÃ£o`, `â€”`) e causar `ParserError`. Converta para **UTF-8 com BOM**:
>
> ```powershell
> foreach ($f in @("prepare.ps1","install.ps1","uninstall.ps1")) {
>     if (Test-Path $f) {
>         $c = Get-Content $f -Raw -Encoding UTF8
>         [IO.File]::WriteAllText((Resolve-Path $f), $c, (New-Object System.Text.UTF8Encoding($true)))
>         Write-Host "Convertido: $f"
>     }
> }
> ```

### 2. Instalar na máquina de destino

Copie a **pasta inteira** do projeto (incluindo `node\`, `ffmpeg\`, `node_modules\`) para a máquina Windows de destino.

Abra o PowerShell **como usuário normal** (o script eleva via UAC) e rode:

```powershell
cd C:\caminho\para\audio-rec
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

O script vai:

1. Elevar privilégios (UAC)
2. Validar `node\node.exe`, `ffmpeg\ffmpeg.exe` e `node_modules\node-windows`
3. Parar o serviço `AudioRecorder` se já existir
4. Copiar tudo para `C:\Program Files\AudioRecorder` (via `robocopy`)
5. Registrar o **serviço do Windows** (`AudioRecorder`) e iniciá-lo
6. Aguardar subir e abrir `http://localhost:3131` no navegador

**Saída esperada:**

```
Elevando privilégios...
Copiando arquivos para C:\Program Files\AudioRecorder...
Registrando serviço do Windows...
Serviço instalado e iniciado.
Abrindo http://localhost:3131

Instalação concluída em C:\Program Files\AudioRecorder
Serviço: AudioRecorder (veja services.msc)
```

#### Inicialização automática

O serviço `AudioRecorder` é registrado com `StartType = Automatic`. Ou seja, **sobe sozinho a cada boot do Windows**, independente de login do usuário.

```powershell
# Ver status
Get-Service AudioRecorder

# Desativar o auto-start (inicia só manualmente)
Set-Service AudioRecorder -StartupType Manual

# Reativar
Set-Service AudioRecorder -StartupType Automatic
```

> **Navegador no boot**: o serviço roda em **Session 0** (sem desktop), então `open("http://localhost:3131")` não consegue abrir o navegador automaticamente — falha silenciosa. O usuário precisa abrir `http://localhost:3131` manualmente após o login. Se quiser que o navegador abra sozinho, crie um atalho na pasta Inicializar (Startup):
>
> ```powershell
> $lnk = Join-Path ([Environment]::GetFolderPath("Startup")) "AudioRecorder.url"
> Set-Content -Path $lnk -Value "[InternetShortcut]`nURL=http://localhost:3131" -Encoding ASCII
> ```

### 3. Configurar a fonte de áudio do sistema (Windows)

O `ffmpeg` no Windows só captura o que o driver expõe como **dispositivo de entrada**. Para o áudio do sistema (o que sai das caixas), há duas opções:

#### Opção A — Stereo Mix (mais simples)

1. Clique com o botão direito no ícone de som da bandeja → **Sons** (ou Configurações → Sistema → Som → Mais configurações de som)
2. Aba **Gravação**
3. Clique com o botão direito em espaço vazio → marque **Mostrar dispositivos desabilitados** e **Mostrar dispositivos desconectados**
4. Se aparecer **Stereo Mix** (ou **Mixagem estéreo**), botão direito → **Habilitar**
5. Se **não aparecer** mesmo com dispositivos desabilitados visíveis, o driver (Realtek, etc.) não expõe — vá para a Opção B

Confirme que o FFmpeg vê o dispositivo:

```powershell
.\ffmpeg\ffmpeg.exe -hide_banner -list_devices true -f dshow -i dummy
```

Deve listar, na seção `DirectShow audio devices`:

```
"Stereo Mix (Realtek(R) Audio)" (audio)
```

#### Opção B — VB-Cable (funciona em qualquer máquina)

1. Baixe em https://vb-audio.com/Cable/ e instale **como administrador** (o instalador pede reinicialização)
2. Após reiniciar, confirme que o FFmpeg vê:
   ```powershell
   .\ffmpeg\ffmpeg.exe -hide_banner -list_devices true -f dshow -i dummy
   ```
   Deve aparecer `"CABLE Output (VB-Audio Virtual Cable)" (audio)`
3. **Roteamento** para você continuar ouvindo o áudio pelas caixas/fones:
   - **Sons → Reprodução**: defina **CABLE Input (VB-Audio Virtual Cable)** como padrão
   - **Sons → Gravação**: abra **CABLE Output** → aba **Ouvir** → marque **"Escutar este dispositivo"** → selecione suas caixas/fones reais
   - Assim o áudio vai para o CABLE Input → é capturado pelo CABLE Output → e você escuta pela saída física escolhida

### 4. Validar a instalação

```powershell
# 1. Serviço rodando?
Get-Service AudioRecorder
# Status deve ser Running

# 2. App respondendo?
Invoke-WebRequest http://localhost:3131/api/devices -UseBasicParsing | Select-Object -ExpandProperty Content
# Deve retornar JSON com Stereo Mix (isMonitor:true) e OBSBOT (isInput:true)

# 3. Abrir no navegador
start http://localhost:3131
```

Na interface:

- **Monitor (sistema)**: selecione `Stereo Mix (...)` ou `CABLE Output (...)`
- **Microfone**: `OBSBOT Meet SE Microphone` já vem pré-selecionado
- **Pasta de destino**: clique em 📁 e escolha
- **REC** → **Stop**

---

## Uso

1. **Monitor (sistema)**: dispositivo de saída (`.monitor` no Linux; `Stereo Mix` ou `CABLE Output` no Windows)
2. **Microfone**: microfone físico (OBSBOT pré-selecionado se disponível)
3. **Nome do arquivo**: prefixo (recebe timestamp automático, ex.: `reuniao_16-12-2026_14-30-00.mp3`)
4. **Formato**: MP3 (192k), WAV ou OPUS (128k)
5. **Pasta de destino**: clique em **📁** para navegar e escolher
6. **REC**: inicia gravação + timer + visualização
7. **Stop**: finaliza e salva
8. **Delete**: apaga o último arquivo gravado
9. **Save**: abre a pasta do arquivo no gerenciador nativo

A pasta escolhida é salva no `localStorage` e restaurada ao recarregar.

---

## Estrutura do projeto

```
audio-rec/
├── server.js                      # Express + rotas + injeção de PATH (Windows)
├── package.json
├── services/
│   ├── DeviceService.js           # lista dispositivos (pactl / ffmpeg dshow)
│   ├── FileBrowserService.js      # navegação de pastas
│   ├── RecorderService.js         # ciclo de vida do ffmpeg
│   ├── FileService.js             # serve/delete/upload
│   └── SystemService.js           # abre pasta no SO
├── utils/
│   ├── helpers.js                 # run, timestampName, expandPath
│   └── platform.js                # isLinux / isWindows / isMac
├── public/
│   ├── index.html
│   ├── style.css
│   └── js/
│       ├── app.js                 # orquestrador
│       ├── api.js                 # camada HTTP
│       ├── dom.js                 # helper $
│       ├── storage.js             # localStorage encapsulado
│       ├── timer.js
│       ├── recorder.js            # REC/Stop
│       ├── folderModal.js         # modal de pastas
│       └── visualizer.js          # dual BarVisualizer
├── node/                          # Node.js portátil (Windows)
│   └── node.exe
├── ffmpeg/                        # FFmpeg portátil (Windows)
│   └── ffmpeg.exe
├── install-service.cjs            # registra serviço (node-windows)
├── uninstall-service.cjs          # remove serviço
├── install.ps1                    # instalador Windows
├── uninstall.ps1                  # desinstalador Windows
├── prepare.ps1                    # baixa Node/FFmpeg + npm install
└── installer.iss                  # script Inno Setup (opcional)
```

---

## Solução de problemas

### 🔴 Windows — `ParserError` ao rodar `install.ps1` / `prepare.ps1`

**Sintoma:**

```
Token 'rode' inesperado na expressão ou instrução.
throw "node.exe nÃ£o encontrado em $SourceDir\node\ â€” rode prepare ...
```

**Causa:** os `.ps1` estão em UTF-8 sem BOM. O PowerShell 5.1 lê como ANSI e os acentos viram lixo, quebrando o parser.

**Solução:** converta os três scripts para UTF-8 com BOM:

```powershell
cd C:\whatareck
foreach ($f in @("prepare.ps1","install.ps1","uninstall.ps1")) {
    if (Test-Path $f) {
        $c = Get-Content $f -Raw -Encoding UTF8
        [IO.File]::WriteAllText((Resolve-Path $f), $c, (New-Object System.Text.UTF8Encoding($true)))
        Write-Host "Convertido: $f"
    }
}
```

**Prevenção:** use PowerShell 7 (`pwsh -File .\install.ps1`, que assume UTF-8) ou remova todos os acentos dos `.ps1` (deixe 100% ASCII).

---

### 🔴 Windows — Serviço instalado mas `Stopped` / `http://localhost:3131` não responde

**Sintoma:**

```powershell
Get-Service AudioRecorder
# Status   Name               DisplayName
# Stopped  audiorecorder.exe  AudioRecorder

Invoke-WebRequest http://localhost:3131/api/devices
# Impossível conectar-se ao servidor remoto
```

**Diagnóstico:**

```powershell
# 1. Logs do serviço
Get-Content "C:\Program Files\AudioRecorder\logs\audiorecorder.err.log" -Tail 100
Get-Content "C:\Program Files\AudioRecorder\logs\audiorecorder.wrapper.log" -Tail 100

# 2. Rode manualmente para ver o erro real
cd "C:\Program Files\AudioRecorder"
.\node\node.exe server.js
```

**Causas comuns:**

| Erro no log / manual | Causa | Correção |
|---|---|---|
| `SyntaxError: ... does not provide an export named 'RecorderService'` | Falta `export` na classe em algum service | Adicione `export class Nome {` (não só `class Nome {`) e reinstale |
| `Cannot find module './services/X.js'` | Arquivo faltando na cópia | Reinstale com `install.ps1` |
| `EADDRINUSE :::3131` | Porta ocupada | `netstat -ano \| findstr :3131` → `Stop-Process -Id <PID> -Force` → `Restart-Service AudioRecorder` |
| `ENOENT: ffmpeg` | `ffmpeg.exe` não encontrado | Verifique `Test-Path .\ffmpeg\ffmpeg.exe` e reinstale |
| Nenhum erro, processo morre imediatamente | `open(...)` falhando em Session 0 | Veja abaixo |

**Verificar todos os `export` de uma vez:**

```powershell
cd C:\whatareck
Select-String -Path .\services\*.js, .\utils\*.js -Pattern "^export "
```

Cada service precisa de `export class Nome`. Os utils precisam de `export function` ou `export const`.

**Sobre `open()` em Session 0:** o `server.js` chama `open("http://localhost:3131")` no `listen()`. Como o serviço roda em Session 0 (sem desktop), isso falha — mas há um `.catch(() => {})` que engole o erro. Se mesmo assim derrubar o processo (exceção síncrona), comente temporariamente a linha `open(...)` no `server.js`, reinstale e teste. A correção definitiva é só chamar `open` quando não estiver como serviço (via variável de ambiente definida no `install-service.cjs`).

---

### 🔴 Windows — `/api/devices` retorna `[]`

**Sintoma:**

```powershell
Invoke-WebRequest http://localhost:3131/api/devices -UseBasicParsing | Select-Object -ExpandProperty Content
# []
```

**Causa A:** o `ffmpeg` empacotado não está sendo encontrado pelo `DeviceService`/`RecorderService`.

O `DeviceService.listWindows()` usa `spawn` com `ffmpegBin()`, que resolve `./ffmpeg/ffmpeg.exe` com caminho absoluto. Se o `ffmpeg.exe` não existir, cai em `"ffmpeg"` (PATH global) — que não existe no Windows por padrão.

**Verificar:**

```powershell
Test-Path "C:\Program Files\AudioRecorder\ffmpeg\ffmpeg.exe"
# True esperado

# Teste o ffmpeg empacotado diretamente
& "C:\Program Files\AudioRecorder\ffmpeg\ffmpeg.exe" -hide_banner -list_devices true -f dshow -i dummy
```

Se o comando acima listar dispositivos mas `/api/devices` retornar `[]`:

- Verifique que `DeviceService.js` usa `spawn` (não `exec`) e `ffmpegBin()`
- Teste o `DeviceService` isolado:
  ```powershell
  cd "C:\Program Files\AudioRecorder"
  .\node\node.exe -e "import('./services/DeviceService.js').then(async m => { const d = new m.DeviceService(); console.log(JSON.stringify(await d.listDevices(), null, 2)); })"
  ```
- Se o teste isolado retornar `[]`, o parse do regex falhou. O padrão é `/"([^"]+)"\s*\(audio\)/g` — confira se o `ffmpeg` na máquina lista no formato `"Nome" (audio)` (é o padrão do `dshow`).

**Causa B:** o `ffmpeg -list_devices` não lista dispositivos de áudio porque **não há Stereo Mix nem VB-Cable habilitados**.

Rode:

```powershell
.\ffmpeg\ffmpeg.exe -hide_banner -list_devices true -f dshow -i dummy
```

Se a seção `DirectShow audio devices` mostrar só microfone (e nenhum `Stereo Mix` / `CABLE Output`), o `DeviceService` classifica o microfone como `isInput: true` e **não há nenhum `isMonitor: true`** → o dropdown Monitor fica vazio (mas `/api/devices` retorna o microfone, não `[]`).

Nesse caso: habilite **Stereo Mix** (seção Windows → Configurar áudio do sistema) ou instale **VB-Cable**.

---

### 🔴 Windows — `ffmpeg` não reconhecido como comando no PowerShell

**Sintoma:**

```powershell
ffmpeg -list_devices true -f dshow -i dummy
# ffmpeg : O termo 'ffmpeg' não é reconhecido...
```

**Causa:** `ffmpeg` não está no PATH global do Windows — e **não precisa estar**. O gravador usa o `ffmpeg.exe` empacotado em `.\ffmpeg\`.

**Solução:** chame pelo caminho completo:

```powershell
.\ffmpeg\ffmpeg.exe -hide_banner -list_devices true -f dshow -i dummy
```

Se o `ffmpeg.exe` empacotado não existir (`Test-Path .\ffmpeg\ffmpeg.exe` → `False`), rode `prepare.ps1` de novo:

```powershell
Remove-Item .\ffmpeg\ffmpeg.exe -ErrorAction SilentlyContinue
powershell -ExecutionPolicy Bypass -File .\prepare.ps1
```

---

### 🟡 Windows — `Error opening input file dummy` no `-list_devices`

**Sintoma:**

```
Error opening input file dummy.
```

**Causa:** esperado. O `-i dummy` é só um truque para forçar o `ffmpeg` a listar dispositivos e sair. O `ffmpeg` lista no `stderr` e sai com código != 0. **Ignore** — a lista de dispositivos já foi impressa antes do erro.

---

### 🔴 Windows — MP3 corrompido/truncado ao clicar Stop

**Sintoma:** o arquivo gerado abre mas está cortado ou não toca.

**Causa:** `stop()` usando `this.ffmpegProc.kill("SIGINT")`. No Windows, `kill("SIGINT")` vira `TerminateProcess` (kill duro) — o ffmpeg não finaliza o MP3 corretamente.

**Solução:** o `RecorderService.stop()` deve usar `stdin.write("q")` (cross-platform, finaliza graciosamente). Já está aplicado na versão atual:

```js
this.ffmpegProc.stdin.write("q");
this.ffmpegProc.stdin.end();
```

Se o seu `RecorderService.js` ainda tiver `kill("SIGINT")`, atualize para a versão corrigida.

---

### 🟡 Windows — Visualização do "Áudio do Sistema" mostra erro

**Sintoma:** card "Áudio do Sistema" exibe:

```
Monitor não exposto pelo navegador. No Linux: crie a fonte system_audio. No Windows: habilite Stereo Mix ou instale VB-Cable.
```

**Causa:** o Chrome não expõe o Stereo Mix (ou VB-Cable) como `audioinput` — geralmente porque o dispositivo não está habilitado no sistema.

**Solução:**

1. Habilite Stereo Mix (Painel de Som → Gravação → botão direito → Mostrar dispositivos desabilitados → Stereo Mix → Habilitar) **ou** instale VB-Cable
2. Feche e reabra o Chrome (o `enumerateDevices` é cacheado por sessão)
3. Verifique no DevTools (F12 → Console):
   ```js
   (await navigator.mediaDevices.enumerateDevices())
     .filter(d => d.kind === "audioinput")
     .forEach(d => console.log(d.label));
   ```
   Deve aparecer `Stereo Mix (...)` ou `CABLE Output (...)`.
4. Se ainda não aparecer: Configurações do Windows → Privacidade e segurança → Microfone → permita que apps da área de trabalho acessem o microfone.

---

### 🟡 Windows — `prepare.ps1` não baixa o `node.exe` / `ffmpeg.exe`

**Sintoma:** `Test-Path .\node\node.exe` → `False` após rodar `prepare.ps1`.

**Causas:**

- Sem conexão com a internet, ou firewall/proxy bloqueando `nodejs.org` / `gyan.dev`
- Versão do Node inexistente (ex.: `-NodeVersion "99.0.0"`)

**Solução:** verifique a saída do `prepare.ps1` (deve mostrar `Baixando Node.js ...`). Se falhar o download, rode com `-Verbose` ou teste o download direto:

```powershell
Invoke-WebRequest -Uri "https://nodejs.org/dist/v22.11.0/node-v22.11.0-win-x64.zip" -OutFile "$env:TEMP\node.zip" -UseBasicParsing
```

Se baixar, o problema era só o script; se não, é rede/proxy.

---

### 🟡 Windows — `robocopy falhou (exit 8)` no `install.ps1`

**Sintoma:**

```
robocopy falhou (exit 8).
```

**Causa:** `robocopy` retorna exit code >= 8 quando há falha real (arquivo em uso, permissão negada). Normalmente é porque o serviço `AudioRecorder` ainda está rodando e segurando algum arquivo em `Program Files\AudioRecorder`.

**Solução:**

```powershell
Stop-Service AudioRecorder -Force
Start-Sleep -Seconds 2
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Se persistir, feche também o Chrome (que pode estar com o app aberto) e processos `node.exe`:

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
```

---

### 🔴 Linux — Card "Áudio do Sistema" mostra erro

**Sintoma:** mensagem de erro no card de sistema, mesmo com o áudio do sistema tocando.

**Causa:** o Chrome no Linux não expõe monitores PulseAudio como `audioinput`. É preciso criar a fonte remapeada `system_audio` (seção Linux → Configurar a fonte de áudio do sistema).

**Verificação:**

```bash
pactl list short sources | grep system_audio
```

Se não aparecer nada, a fonte não foi criada/persistida — refaça os passos 3.2 e 3.3.

Se aparecer mas o Chrome não listar, confirme via DevTools:

```js
(await navigator.mediaDevices.enumerateDevices())
  .filter(d => d.kind === "audioinput")
  .forEach(d => console.log(d.label));
```

Deve aparecer `SystemAudio`.

---

### 🟡 Linux — `system_audio` aparece no dropdown de Microfone

**Sintoma:** o dropdown "Microfone" lista `system_audio` junto com microfones reais.

**Causa:** o `DeviceService.listLinux()` filtra `system_audio` da lista de dispositivos retornada ao frontend. Se aparecer no dropdown, o filtro não está sendo aplicado.

**Verificação:**

```bash
curl http://localhost:3131/api/devices | head -c 500
```

Deve retornar JSON **sem** `"name": "system_audio"`. Se aparecer, confira `services/DeviceService.js`:

```js
const isRemapSource = (name) => name === "system_audio";
```

---

### 🟡 Linux — `pulseaudio: command not found` ao tentar reiniciar

**Sintoma:**

```bash
pulseaudio -k && pulseaudio --start
# Command 'pulseaudio' not found
```

**Causa:** o sistema usa **PipeWire** (não PulseAudio clássico). O `pactl` e o `pipewire-pulse` fazem a compatibilidade.

**Solução:** use os comandos do PipeWire (seção Linux → 3.3):

```bash
systemctl --user restart pipewire-pulse
```

Ou carregue a fonte apenas em runtime:

```bash
pactl load-module module-remap-source \
  master=<nome-do-monitor> \
  source_name=system_audio \
  source_properties=device.description=SystemAudio
```

---

### 🟡 Linux — Duas fontes `system_audio` aparecem após restart

**Sintoma:**

```bash
pactl list short sources | grep system_audio
# 224  system_audio  ...
# 244  system_audio  ...
```

**Causa:** o `module-remap-source` foi carregado mais de uma vez (runtime + persistido no drop-in, ou tentativa anterior).

**Solução:**

```bash
# Remove todos os módulos remap
for m in $(pactl list short modules | grep module-remap-source | awk '{print $1}'); do
  pactl unload-module "$m"
done

# Recarrega uma única vez
pactl load-module module-remap-source \
  master=<nome-do-monitor> \
  source_name=system_audio \
  source_properties=device.description=SystemAudio

# Verifica que há só um
pactl list short sources | grep system_audio
```

Se voltar duplicado após `systemctl --user restart pipewire-pulse`, há outra origem carregando o módulo — investigue:

```bash
grep -rn "module-remap-source" ~/.config /etc/pulse 2>/dev/null
```

---

### 🟡 Linux — Visualização do Microfone captura dispositivo diferente do gravado

**Sintoma:** o card "Microfone" anima com o áudio de um microfone diferente do selecionado no dropdown.

**Causa:** o `Visualizer` captura o primeiro `audioinput` não-monitor exposto pelo Chrome, que pode não coincidir com o dispositivo escolhido no dropdown. A gravação (ffmpeg) usa **corretamente** o dispositivo do dropdown — é só a visualização que pode divergir.

**Solução (não implementada):** casar `label` do `enumerateDevices()` com `$("inputDevice").value` no `visualizer.js`. Não é obrigatório — funciona, só não alinha.

---

### 🟡 Geral — Porta 3131 já em uso

**Sintoma:** serviço não sobe, `EADDRINUSE` nos logs.

**Solução (Windows):**

```powershell
netstat -ano | findstr :3131
# pega o PID da linha LISTENING
Stop-Process -Id <PID> -Force
Restart-Service AudioRecorder
```

**Solução (Linux):**

```bash
lsof -i :3131
kill -9 <PID>
```

---

### 🟡 Geral — `DELETE` / `Save` não funciona

**Sintoma:** botão Delete ou Save parece fazer nada.

**Causa (herdada do código original):** `api.deleteFile`, `api.openFolder` e `api.stop` não checam `res.ok`. Se o backend responder 404/400, a UI trata como sucesso silencioso.

**Diagnóstico:** abra o DevTools (F12 → Network) e execute a ação. Veja se a requisição retornou erro.

**Causas comuns:**

- Delete: `currentOutputPath` aponta para arquivo já removido → 404
- Save: pasta do arquivo não existe mais → 400 (`Pasta inválida`)

Não é bug crítico — a gravação não é afetada.

---

## Desinstalação

### Windows

```powershell
cd "C:\Program Files\AudioRecorder"
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

O script eleva, remove o serviço (`uninstall-service.cjs`), aguarda 2s e apaga `C:\Program Files\AudioRecorder`.

> Se os `.ps1` foram excluídos da cópia (o `robocopy` do `install.ps1` exclui `*.ps1`), rode o `uninstall.ps1` a partir da pasta de origem.

### Linux

```bash
# Pare o servidor (Ctrl+C no terminal, ou kill do processo)
# Remova dependências instaladas
rm -rf node_modules

# (Opcional) Remova a fonte virtual system_audio
pactl unload-module $(pactl list short modules | grep module-remap-source | awk '{print $1}')

# (Opcional) Remova o drop-in persistido
rm ~/.config/pipewire/pipewire-pulse.conf.d/50-system-audio.conf
systemctl --user restart pipewire-pulse
```

---

## Observação sobre o `amerge`

O `RecorderService` usa:

```js
"-filter_complex", "[0:a][1:a]amerge=inputs=2[a]"
```

Isso **concatena** os canais (estéreo + estéreo → 4 canais), e o encoder faz downmix para estéreo. Funciona, mas **não permite balancear volumes** entre sistema e microfone.

Se um dos áudios estiver muito baixo em relação ao outro, troque por `amix` com pesos:

```js
"-filter_complex", "[0:a][1:a]amix=inputs=2:duration=longest:weights=1 2:dropout_transition=0[a]"
```

- `weights=1 2` → sistema peso 1, microfone peso 2 (aumenta o mic)
- `weights=2 1` → sistema peso 2, microfone peso 1
- `weights=1 1` → mixagem equilibrada

---

## Referência rápida

### Comandos úteis (Windows)

```powershell
# Status do serviço
Get-Service AudioRecorder

# Parar / Iniciar / Reiniciar
Stop-Service AudioRecorder
Start-Service AudioRecorder
Restart-Service AudioRecorder

# Ver logs
Get-Content "C:\Program Files\AudioRecorder\logs\audiorecorder.err.log" -Tail 100
Get-Content "C:\Program Files\AudioRecorder\logs\audiorecorder.wrapper.log" -Tail 100

# Testar API
Invoke-WebRequest http://localhost:3131/api/devices -UseBasicParsing | Select-Object -ExpandProperty Content

# Listar dispositivos de áudio via ffmpeg empacotado
.\ffmpeg\ffmpeg.exe -hide_banner -list_devices true -f dshow -i dummy

# Rodar server.js manualmente (debug)
cd "C:\Program Files\AudioRecorder"
.\node\node.exe server.js
```

### Comandos úteis (Linux)

```bash
# Rodar em primeiro plano
npm start

# Listar fontes de áudio
pactl list short sources

# Listar monitores
pactl list short sources | grep monitor

# Listar módulos remap carregados
pactl list short modules | grep remap

# Recarregar pipewire-pulse
systemctl --user restart pipewire-pulse

# Testar API
curl http://localhost:3131/api/devices

# Ver dispositivos que o Chrome vê (no DevTools do navegador)
# (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput").forEach(d => console.log(d.label))
```

---

## Licença

Uso pessoal / interno. Sem licença definida.