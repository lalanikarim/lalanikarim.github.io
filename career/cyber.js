/* Cyber resume — renders from data/resume.json (Terminal Ghost theme) */
"use strict";

const DATA_URL = "data/resume.json";
const THEME_KEY = "career-theme"; // shared with the clean version

let resumeData = null;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Theme ----------
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("theme-toggle");
  if (btn) btn.textContent = theme === "dark" ? "[ ☀ ]" : "[ ☾ ]";
}

function initTheme() {
  applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
  document.getElementById("theme-toggle").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });
}

// ---------- Typing headline ----------
function typeName(text) {
  const target = document.getElementById("typed");
  if (reducedMotion) {
    target.textContent = text;
    return;
  }
  let i = 0;
  const step = () => {
    target.textContent = text.slice(0, ++i);
    if (i < text.length) window.setTimeout(step, 45 + Math.random() * 40);
  };
  window.setTimeout(step, 300);
}

// ---------- Rendering ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderMasthead(data) {
  typeName(data.name);
  document.getElementById("headline").textContent = data.title;
  document.getElementById("location").textContent = data.location;
  // Parse as local date parts to avoid timezone shift (e.g. UTC midnight → previous day).
  const [y, m, d] = data.lastUpdated.split("-").map(Number);
  document.getElementById("updated").textContent =
    "updated " + new Date(y, m - 1, d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  const bar = document.getElementById("contact-bar");
  const items = [
    ["mailto:" + data.contact.email, data.contact.email],
    ["tel:" + data.contact.phone.replace(/\s/g, ""), data.contact.phone],
    [data.contact.linkedin, "linkedin"],
    [data.contact.github, "github"],
  ];
  for (const [href, label] of items) {
    const a = el("a", null, label);
    a.href = href;
    if (href.startsWith("http")) a.target = "_blank";
    bar.appendChild(a);
  }
}

function renderNav() {
  const list = document.getElementById("nav-list");
  for (const section of document.querySelectorAll("[data-section]")) {
    const li = el("li");
    const a = el("a", null, section.querySelector("h2").textContent.replace(/^\/\//, "").trim());
    a.href = "#" + section.id;
    li.appendChild(a);
    list.appendChild(li);
  }
}

function renderSummary(data) {
  document.getElementById("summary-text").textContent = data.summary;
}

function renderCompetencies(data) {
  const list = document.getElementById("competency-list");
  for (const c of data.competencies) {
    const li = el("li");
    li.dataset.searchable = `${c.label} ${c.detail}`.toLowerCase();
    li.appendChild(el("span", "label", c.label + " — "));
    li.appendChild(document.createTextNode(c.detail));
    list.appendChild(li);
  }
}

function renderExperience(data) {
  const list = document.getElementById("experience-list");
  for (const job of data.experience) {
    const article = el("article", "job reveal");
    article.dataset.searchable = [
      job.company, job.role, job.period, job.location,
      ...(job.tags || []), ...job.highlights,
    ].join(" ").toLowerCase();
    // Stagger the dot pulse so the timeline doesn't blink in unison.
    article.style.setProperty("--pulse-delay", `${(list.children.length * 0.4) % 3}s`);

    const head = el("div", "job-head");
    head.appendChild(el("span", "role", job.role));
    head.appendChild(el("span", "company", job.company));
    head.appendChild(el("span", "period", job.period));
    head.appendChild(el("span", "loc", job.location));
    head.appendChild(el("span", "chevron", "▾"));

    const body = el("div", "job-body");
    if (job.tags && job.tags.length) {
      const tags = el("div", "tags");
      for (const t of job.tags) tags.appendChild(el("span", "tag", t));
      body.appendChild(tags);
    }
    const ul = el("ul");
    for (const h of job.highlights) ul.appendChild(el("li", null, h));
    body.appendChild(ul);

    head.addEventListener("click", () => article.classList.toggle("collapsed"));
    article.appendChild(head);
    article.appendChild(body);
    list.appendChild(article);
  }
}

function renderProjects(data) {
  const list = document.getElementById("project-list");
  for (const p of data.projects) {
    const li = el("li");
    li.dataset.searchable = `${p.name} ${p.detail}`.toLowerCase();
    li.appendChild(el("span", "name", p.name + " — "));
    li.appendChild(document.createTextNode(p.detail));
    list.appendChild(li);
  }
}

function renderSkills(data) {
  const grid = document.getElementById("skills-grid");
  for (const [category, skills] of Object.entries(data.skills)) {
    const group = el("div", "skill-group");
    group.appendChild(el("h3", null, category));
    const chips = el("div", "chips");
    for (const s of skills) {
      const chip = el("span", "chip", s);
      chip.dataset.searchable = `${category} ${s}`.toLowerCase();
      chips.appendChild(chip);
    }
    group.appendChild(chips);
    grid.appendChild(group);
  }
}

function renderEducation(data) {
  const list = document.getElementById("education-list");
  for (const e of data.education) {
    const li = el("li");
    li.dataset.searchable = `${e.school} ${e.degree} ${e.period}`.toLowerCase();
    li.appendChild(el("div", "degree", e.degree));
    li.appendChild(el("div", null, e.school));
    li.appendChild(el("div", "period", e.period));
    list.appendChild(li);
  }
}

// ---------- Search / filter ----------
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Word-boundary match so "eks" doesn't light up "weeks".
function buildMatcher(q) {
  const first = q[0];
  const prefix = /[a-z0-9]/i.test(first) ? "\\b" : "";
  return new RegExp(prefix + escapeRegex(q), "i");
}

function initSearch() {
  const input = document.getElementById("search");
  const noResults = document.getElementById("no-results");

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    const active = q.length > 0;
    const matcher = active ? buildMatcher(q) : null;
    let visibleCount = 0;

    for (const section of document.querySelectorAll("[data-section]")) {
      let sectionVisible = 0;
      for (const item of section.querySelectorAll("[data-searchable]")) {
        const match = !active || matcher.test(item.dataset.searchable);
        item.style.display = match ? "" : "none";
        if (match) sectionVisible++;
      }
      section.style.display = active && sectionVisible === 0 ? "none" : "";
      visibleCount += sectionVisible;
    }

    noResults.hidden = !(active && visibleCount === 0);
  });
}

// ---------- Scrollspy + reveal ----------
function initObservers() {
  const links = new Map(
    [...document.querySelectorAll("#nav-list a")].map((a) => [a.getAttribute("href").slice(1), a])
  );

  const spy = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          for (const a of links.values()) a.classList.remove("active");
          const link = links.get(entry.target.id);
          if (link) link.classList.add("active");
        }
      },
      { rootMargin: "-30% 0px -60% 0px" }
    );

  const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in");
          reveal.unobserve(entry.target);
        }
      },
      { threshold: 0.12 }
    );

  for (const section of document.querySelectorAll("[data-section]")) {
    spy.observe(section);
    if (!reducedMotion) reveal.observe(section);
  }
  let jobCount = 0;
  for (const job of document.querySelectorAll(".job.reveal")) {
    // Small stagger per card, capped so deep lists don't lag.
    job.style.transitionDelay = `${Math.min(jobCount++, 5) * 60}ms`;
    if (!reducedMotion) reveal.observe(job);
  }
}

// ---------- Boot ----------
document.addEventListener("DOMContentLoaded", async () => {
  initTheme();
  try {
    const res = await fetch(DATA_URL, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    resumeData = await res.json();
  } catch (err) {
    document.getElementById("summary-text").textContent =
      `failed to load resume data (${err.message})`;
    return;
  }

  renderMasthead(resumeData);
  renderNav();
  renderSummary(resumeData);
  renderCompetencies(resumeData);
  renderExperience(resumeData);
  renderProjects(resumeData);
  renderSkills(resumeData);
  renderEducation(resumeData);
  initSearch();
  initObservers();

  document.getElementById("print-btn").addEventListener("click", () => window.print());
});
