import { $ } from "./dom.js";
import { saveFolder } from "./storage.js";

export class FolderModal {
    constructor(app) {
        this.app = app;
        this.cwd = null;
        this.parent = null;

        $("btnBrowseFolder").onclick = () => this.open();
        $("modalCancel").onclick = () => {
            $("folderModal").classList.add("hidden");
            $("folderModal").classList.remove("flex");
        }; $("modalUp").onclick = () => {
            if (!this.parent) return;
            this.load(this.parent);
        };
        $("modalSelect").onclick = () => {
            if (!this.cwd) return;
            $("folder").value = this.cwd;
            saveFolder(this.cwd);
            $("folderModal").classList.add("hidden");
            $("folderModal").classList.remove("flex");
            this.app.updateUI();
        };
    }

    async open(start = null) {
        $("folderModal").classList.remove("hidden");
        $("folderModal").classList.add("flex");
        await this.load(start);
    }

    async load(dir) {
        try {
            const data = await this.app.api.browse(dir);
            if (data.error) return alert(data.error);

            this.cwd = data.cwd;
            this.parent = data.parent;

            $("modalPath").value = data.cwd;

            const list = $("modalList");
            list.innerHTML = "";

            data.dirs.forEach((d) => {
                const row = document.createElement("div");
                row.className =
                    "flex items-center gap-2 p-2 rounded hover:bg-slate-800 cursor-pointer text-sm";
                row.innerHTML = `<span>📁</span><span class="flex-1 truncate">${d.name}</span>`;
                row.onclick = () => this.load(d.path);
                list.appendChild(row);
            });

            if (data.dirs.length === 0) {
                const p = document.createElement("p");
                p.className = "p-3 text-sm text-slate-500";
                p.textContent = "Nenhuma subpasta.";
                list.appendChild(p);
            }
        } catch (e) {
            alert("Erro ao navegar: " + e.message);
        }
    }
}