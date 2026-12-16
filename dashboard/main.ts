import "zone.js";
import {
  Component,
  Input,
  computed,
  signal,
  inject,
  ElementRef,
  ViewChild,
} from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { provideHttpClient, HttpClient } from "@angular/common/http";
import { firstValueFrom, timeout } from "rxjs";
import {
  Row,
  Filter,
  initial,
  tones,
  parse,
  stats,
  filterRows,
  csv,
} from "./model";

@Component({
  selector: "ico",
  template:
    '<svg width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use [attr.href]="link"/></svg>',
})
class Icon {
  @Input({ required: true }) name!: string;
  get link() {
    return "icons.svg#" + this.name;
  }
}
@Component({
  selector: "summary-card",
  imports: [Icon],
  template: ` <div class="metric-title"><ico [name]="icon" />{{ label }}</div>
    <strong>{{ value }}</strong
    ><small>{{ suffix }}</small>`,
})
class Metric {
  @Input() icon = "";
  @Input() label = "";
  @Input() value: string | number = "";
  @Input() suffix = "";
}
type Account = { demo: boolean; username?: string; role?: string };
type Board = {
  revision: number;
  rows: unknown;
  history: { id: number; action: string; role: string; at: number }[];
};
@Component({
  selector: "app-root",
  imports: [Icon, Metric],
  templateUrl: "./panel.html",
})
class App {
  private http = inject(HttpClient);
  @ViewChild("panel", { static: true }) panel!: ElementRef<HTMLDialogElement>;
  @ViewChild("help", { static: true }) help!: ElementRef<HTMLDialogElement>;
  loading = signal(true);
  error = signal(false);

  data = signal<Row[]>([]);

  filters = signal<Filter>({ ...initial });
  page = signal(0);
  pageSize = 6;
  selected = signal(0);
  overview = signal(true);
  tones = tones;
  rows = this.data;
  ticket = computed(() => this.rows().find((t) => t.id === this.selected()));
  filtered = computed(() => filterRows(this.rows(), this.filters()));
  metrics = computed(() => stats(this.filtered()));
  pages = computed(() =>
    Math.max(1, Math.ceil(this.filtered().length / this.pageSize)),
  );
  visibleRows = computed(() =>
    this.filtered().slice(
      this.page() * this.pageSize,
      (this.page() + 1) * this.pageSize,
    ),
  );
  bars = computed(() => {
    const f = this.filters(),
      rows = filterRows(this.rows(), { ...f, day: 0 });
    const days = Array.from(
      { length: f.period },
      (_, i) => 14 - f.period + i + 1,
    );
    const counts = days.map((day) => rows.filter((t) => t.day === day).length);
    const max = Math.max(1, ...counts);
    return days.map((day, i) => ({
      day,
      count: counts[i],
      height: (counts[i] * 100) / max,
    }));
  });
  distribution = computed(() => {
    const rows = filterRows(this.rows(), { ...this.filters(), tone: "" });
    return tones.map((tone) => ({
      tone,
      count: rows.filter((r) => r.tone === tone).length,
    }));
  });
  total = computed(() => this.distribution().reduce((s, x) => s + x.count, 0));
  fill = computed(() => {
    const [a, b] = this.distribution(),
      n = this.total();
    const first = (a.count * 100) / n,
      second = ((a.count + b.count) * 100) / n;
    return n
      ? "conic-gradient(var(--green) 0 " +
          first +
          "%,var(--neutral) " +
          first +
          "% " +
          second +
          "%,var(--coral) " +
          second +
          "% 100%)"
      : "#e7eaf1";
  });

  account = signal<Account>({ demo: false });
  roles: Record<string, string> = {
    Admin: "Yönetici",
    Manager: "Ekip lideri",
    Agent: "Temsilci",
  };
  busy = signal(false);
  notice = signal("");
  history = signal<Board["history"]>([]);
  revision = signal(0);
  mode = signal("");
  confirmDelete = signal(false);
  hub?: import("@microsoft/signalr").HubConnection;
  request<T>(method: string, path: string, body?: unknown) {
    return firstValueFrom(
      this.http
        .request<T>(method, "/api/" + path, {
          body,
          headers: { "X-Desk": "1" },
        })
        .pipe(timeout(25000)),
    );
  }
  async ngOnInit() {
    await this.load();
  }
  async load() {
    this.error.set(false);
    this.loading.set(true);
    try {
      const info = await this.request<Account>("GET", "info");
      this.account.set(info);
      if (info.demo && !info.role) await this.login("demo/Manager");
      else if (info.role) await this.refresh();
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
  async refresh() {
    this.accept(await this.request<Board>("GET", "tickets"));
    if (!this.account().demo && !this.hub) {
      const { HubConnectionBuilder } = await import("@microsoft/signalr");
      this.hub = new HubConnectionBuilder()
        .withUrl("/events")
        .withAutomaticReconnect()
        .build();
      this.hub.on("revision", (n: number) => {
        if (n > this.revision() && !this.busy())
          this.refresh()
            .then(() => this.notice.set("Ekip değişiklikleri alındı."))
            .catch(() => this.notice.set("Bağlantı kesildi."));
      });
      this.hub.onreconnected(() => this.refresh());
      this.hub
        .start()
        .catch(() => this.notice.set("Canlı bildirimler kullanılamıyor."));
    }
  }
  accept(board: Board) {
    this.data.set(parse(board.rows));
    this.revision.set(board.revision);
    this.history.set(board.history);
    this.page.set(Math.min(this.page(), this.pages() - 1));
  }
  async login(path: string, username = "", password = "") {
    this.busy.set(true);
    this.notice.set("");
    try {
      const result = await this.request<Account>("POST", path, {
        username,
        password,
      });
      this.account.update((a) => ({ ...a, ...result }));
      await this.refresh();
    } catch {
      if (this.account().demo) this.error.set(true);
      this.notice.set("Giriş yapılamadı. Kullanıcı bilgilerini kontrol edin.");
    } finally {
      this.busy.set(false);
    }
  }
  async logout() {
    await this.request("POST", "logout", {});
    await this.hub?.stop();
    this.hub = undefined;
    this.account.set({ demo: false });
    this.data.set([]);
    this.history.set([]);
    this.reset();
  }
  async write(
    method: string,
    id: number,
    fields: object = {},
    dialog?: HTMLDialogElement,
  ) {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set("");
    try {
      const path =
        "tickets" +
        (method === "POST" ? "" : "/" + id) +
        (method === "DELETE" ? "?revision=" + this.revision() : "");
      const board = await this.request<Board>(
        method,
        path,
        method === "DELETE"
          ? undefined
          : { ...fields, revision: this.revision() },
      );
      this.accept(board);
      if (method === "POST") this.reset();
      dialog?.close();
      this.notice.set("Kaydedildi · " + board.history[0].action);
    } catch (e: any) {
      if (e.status === 409) {
        await this.refresh();
        this.notice.set("Görüşmeler güncellendi. Tekrar deneyin.");
      } else
        this.notice.set(
          e.status === 401
            ? "Oturum doldu. Sayfayı yenileyin."
            : e.status === 403
              ? "Bu rol için yetkiniz yok."
              : "Kaydedilemedi. Alanları ve demo sınırını kontrol edin.",
        );
    } finally {
      this.busy.set(false);
    }
  }
  filter(change: Partial<Filter>) {
    this.page.set(0);
    this.filters.update((f) => ({ ...f, ...change }));
  }
  reset() {
    this.filter({ ...initial });
  }
  show(overview: boolean) {
    this.overview.set(overview);
    window.scrollTo(0, 0);
  }
  open(t: Row) {
    this.notice.set("");
    this.confirmDelete.set(false);
    this.selected.set(t.id);
    this.panel.nativeElement.showModal();
  }
  channelIcon(channel: string) {
    return channel === "Telefon"
      ? "Phone"
      : channel === "E-posta"
        ? "Mail"
        : "MessageCircle";
  }
  download() {
    const url = URL.createObjectURL(
      new Blob([csv(this.filtered())], { type: "text/csv;charset=utf-8;" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "ConversationAI.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
bootstrapApplication(App, { providers: [provideHttpClient()] }).catch(
  () =>
    (document.querySelector("app-root")!.textContent =
      "Panel başlatılamadı. Lütfen sayfayı yenileyin."),
);
