(() => {
  const JN = (window.__JOBNESTER_FILL = window.__JOBNESTER_FILL || {});

  JN.setNativeValue = function setNativeValue(el, value) {
    if (value == null) value = "";
    const str = String(value);
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc?.set) desc.set.call(el, str);
    else el.value = str;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  };

  JN.wait = function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  };

  JN.isVisible = function isVisible(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (el.type === "hidden") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || el.type === "file";
  };

  JN.labelText = function labelText(el) {
    const bits = [];
    if (el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lab) bits.push(lab.innerText || lab.textContent || "");
    }
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      bits.push(
        labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent || "")
          .join(" "),
      );
    }
    const parentLabel = el.closest("label");
    if (parentLabel) bits.push(parentLabel.innerText || parentLabel.textContent || "");
    bits.push(
      el.getAttribute("aria-label") || "",
      el.getAttribute("placeholder") || "",
      el.getAttribute("name") || "",
      el.getAttribute("id") || "",
      el.getAttribute("autocomplete") || "",
      el.getAttribute("data-qa") || "",
      el.getAttribute("data-testid") || "",
    );
    return bits.join(" ").toLowerCase().replace(/\s+/g, " ").trim();
  };

  JN.isCombobox = function isCombobox(el) {
    return (
      !!el &&
      (el.getAttribute("role") === "combobox" ||
        el.tagName === "SELECT" ||
        !!el.closest(".select__control, .select-shell"))
    );
  };

  JN.comboboxDisplay = function comboboxDisplay(el) {
    const root =
      el.closest(".select-shell, .select__container, [class*='select']") ||
      el.parentElement;
    const selected = root?.querySelector(
      "[class*='single-value'], [class*='singleValue'], .select__single-value",
    );
    if (selected?.textContent?.trim()) return selected.textContent.trim();
    const hidden = root?.parentElement?.querySelector(
      'input[aria-hidden="true"], input[tabindex="-1"]',
    );
    return (hidden?.value || "").trim();
  };

  JN.fillBySelectors = function fillBySelectors(map, values) {
    const filled = [];
    const skipped = [];
    for (const [key, selectors] of Object.entries(map)) {
      const value = values[key];
      if (value == null || value === "") {
        skipped.push({ field: key, reason: "no value" });
        continue;
      }
      let el = null;
      for (const sel of selectors) {
        try {
          const found = document.querySelector(sel);
          if (found && JN.isVisible(found)) {
            el = found;
            break;
          }
        } catch {
          /* bad selector */
        }
      }
      if (!el) {
        skipped.push({ field: key, reason: "not found" });
        continue;
      }
      if (el.type === "file") {
        skipped.push({ field: key, reason: "file handled separately" });
        continue;
      }
      if (JN.isCombobox(el)) {
        skipped.push({ field: key, reason: "combobox handled separately" });
        continue;
      }
      if (String(el.value || "").trim()) {
        filled.push(key);
        continue;
      }
      JN.setNativeValue(el, value);
      filled.push(key);
    }
    return { filled, skipped };
  };

  JN.setFileInput = function setFileInput(input, file) {
    if (!input || !file) return false;
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };

  JN.base64ToFile = function base64ToFile(base64, fileName, mime) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], fileName || "resume.pdf", {
      type: mime || "application/pdf",
    });
  };

  JN.findResumeFileInputs = function findResumeFileInputs(root = document) {
    const inputs = [...root.querySelectorAll('input[type="file"]')];
    const scored = inputs.map((el) => {
      const meta = `${JN.labelText(el)} ${el.id || ""} ${el.name || ""}`.toLowerCase();
      const accept = (el.getAttribute("accept") || "").toLowerCase();
      let score = 0;
      if (el.id === "resume" || /(?:^|[\s_-])resume(?:$|[\s_-])|\bcv\b|curriculum/.test(meta))
        score += 8;
      if (accept.includes("pdf") || accept.includes(".doc")) score += 3;
      if (!accept || accept === "*/*" || accept.includes("application")) score += 1;
      if (/cover|letter/.test(meta)) score -= 10;
      return { el, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.filter((s) => s.score >= 3).map((s) => s.el);
  };

  JN.uploadResume = function uploadResume(pdfBase64, fileName) {
    if (!pdfBase64) return { uploaded: false, reason: "no pdf" };
    const file = JN.base64ToFile(pdfBase64, fileName || "resume.pdf");
    const preferred = document.querySelector(
      'input[type="file"]#resume, input[type="file"][name="resume"], input[type="file"][id*="resume" i]',
    );
    const inputs = preferred ? [preferred] : JN.findResumeFileInputs();
    if (!inputs.length) {
      const any = [...document.querySelectorAll('input[type="file"]')].filter(
        (el) => !/cover|letter/i.test(`${el.id} ${el.name} ${JN.labelText(el)}`),
      );
      if (!any.length) return { uploaded: false, reason: "no file input" };
      JN.setFileInput(any[0], file);
      return { uploaded: true, count: 1 };
    }
    JN.setFileInput(inputs[0], file);
    return { uploaded: true, count: 1 };
  };

  JN.splitName = function splitName(profile) {
    if (profile.firstName || profile.lastName) {
      return {
        first: profile.firstName || "",
        last: profile.lastName || "",
        full: profile.name || `${profile.firstName || ""} ${profile.lastName || ""}`.trim(),
      };
    }
    const parts = String(profile.name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return {
      first: parts[0] || "",
      last: parts.slice(1).join(" "),
      full: profile.name || "",
    };
  };

  JN.yesNoFromCountry = function yesNoFromCountry(profile, place) {
    const country = String(profile.country || profile.location || "").toLowerCase();
    if (!country || !place) return "";
    const needle = place.toLowerCase();
    if (needle === "united kingdom" || needle === "uk") {
      return /\bunited kingdom\b|\buk\b|\bengland\b|\bscotland\b|\bwales\b|\bnorthern ireland\b/.test(
        country,
      )
        ? "Yes"
        : "No";
    }
    return country.includes(needle) ? "Yes" : "No";
  };

  function optionNodes(el) {
    const listId = el.getAttribute("aria-controls");
    const list = listId ? document.getElementById(listId) : null;
    const scoped = list
      ? [...list.querySelectorAll('[role="option"]')]
      : [...document.querySelectorAll('[role="option"]')].filter(
          (node) => !String(node.id || "").startsWith("iti-"),
        );
    return scoped.filter((node) => (node.textContent || "").trim());
  }

  function matchOption(options, wanted) {
    const needle = wanted.trim().toLowerCase();
    const yesNo = needle === "yes" || needle === "no";
    return (
      options.find((node) => node.textContent.trim().toLowerCase() === needle) ||
      options.find((node) =>
        node.textContent.trim().toLowerCase().startsWith(needle),
      ) ||
      (!yesNo && needle.length >= 3
        ? options.find((node) =>
            node.textContent.trim().toLowerCase().includes(needle),
          )
        : null)
    );
  }

  function press(node, type) {
    node.dispatchEvent(
      new PointerEvent(type === "mousedown" ? "pointerdown" : type === "mouseup" ? "pointerup" : type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        buttons: type === "mouseup" || type === "click" ? 0 : 1,
      }),
    );
    node.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: type === "mouseup" || type === "click" ? 0 : 1,
      }),
    );
  }

  async function openCombobox(el) {
    const control = el.closest(".select__control") || el;
    press(control, "mousedown");
    press(control, "mouseup");
    control.click();
    el.focus();
    await JN.wait(180);
    if (el.getAttribute("aria-expanded") === "true") return true;
    el.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" }),
    );
    await JN.wait(180);
    return el.getAttribute("aria-expanded") === "true" || optionNodes(el).length > 0;
  }

  JN.fillCombobox = async function fillCombobox(el, wanted) {
    if (!el || !wanted) return false;
    const target = String(wanted).trim();
    if (!target) return false;
    if (el.tagName === "SELECT") {
      const match = [...el.options].find((opt) => {
        const text = opt.textContent.trim().toLowerCase();
        return text === target.toLowerCase() || text.startsWith(target.toLowerCase());
      });
      if (!match) return false;
      el.value = match.value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    const current = JN.comboboxDisplay(el);
    if (
      current &&
      (current.toLowerCase() === target.toLowerCase() ||
        current.toLowerCase().includes(target.toLowerCase()) ||
        (target.toLowerCase() === "nigeria" && /\+234/.test(current)))
    ) {
      return true;
    }

    await openCombobox(el);
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      JN.setNativeValue(el, target);
    }
    await JN.wait(220);

    let match = matchOption(optionNodes(el), target);
    if (!match) {
      await openCombobox(el);
      if (el.tagName === "INPUT") JN.setNativeValue(el, target);
      await JN.wait(220);
      match = matchOption(optionNodes(el), target);
    }
    if (!match) {
      el.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }),
      );
      await JN.wait(140);
      return Boolean(JN.comboboxDisplay(el));
    }
    press(match, "mousedown");
    press(match, "mouseup");
    match.click();
    await JN.wait(140);
    const shown = JN.comboboxDisplay(el).toLowerCase();
    const needle = target.toLowerCase();
    const label = JN.labelText(el);
    const phoneCountry =
      el.id === "country" || /^country\b|phone country|country code/.test(label);
    const itiTitle = (
      document.querySelector(".iti__selected-country")?.getAttribute("title") || ""
    ).toLowerCase();
    return Boolean(
      (shown &&
        (shown === needle ||
          shown.includes(needle) ||
          ((needle === "yes" || needle === "no") && shown.startsWith(needle)) ||
          (phoneCountry && /^\+?\d/.test(shown)))) ||
        (phoneCountry && itiTitle && itiTitle.includes(needle)),
    );
  };

  JN.clickCoverLetterManual = async function clickCoverLetterManual() {
    const cover = document.querySelector(
      "#cover_letter, input[type='file'][id*='cover' i], input[type='file'][name*='cover' i]",
    );
    const buttons = [...document.querySelectorAll("button, a, [role='button']")];
    const manuals = buttons.filter((btn) =>
      /enter manually/i.test(btn.textContent || ""),
    );
    let manual = manuals[manuals.length - 1] || null;
    if (cover) {
      const nearby = manuals.find((btn) => {
        const coverBox = cover.getBoundingClientRect();
        const btnBox = btn.getBoundingClientRect();
        return Math.abs(btnBox.top - coverBox.top) < 180;
      });
      if (nearby) manual = nearby;
    }
    if (!manual) return false;
    manual.click();
    await JN.wait(220);
    return true;
  };

  JN.isEeoLabel = function isEeoLabel(label) {
    return /gender|hispanic|latino|veteran|race|ethnicity|disability|eeo|sexual|pronoun|protected veteran|self-identification|self identification/i.test(
      label || "",
    );
  };

  JN.normalizeKeyPart = function normalizeKeyPart(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  };

  JN.answerMemoryKey = function answerMemoryKey(label, company) {
    const text = JN.normalizeKeyPart(label);
    if (!text) return "";
    if (/sponsor|visa/.test(text)) return "visa_sponsorship";
    if (/employment agreement|post employment|restriction/.test(text))
      return "employment_agreements";
    if (/country of residence|current country|where do you (live|reside)/.test(text))
      return "country_of_residence";
    if (/located in the united kingdom|located in the uk|currently in the uk/.test(text))
      return "located_uk";
    if (/phone country|country code|^country$/.test(text)) return "phone_country";
    if (/prefer|preferred name|name you.d prefer/.test(text)) return "preferred_name";
    if (/gitlab username/.test(text)) return "gitlab_username";
    if (/linkedin/.test(text)) return "linkedin";
    if (/interview|accessib|adjustment|accommodation/.test(text))
      return "interview_adjustments";
    if (/previously worked|worked at or consulted|former employee/.test(text)) {
      const slug = JN.normalizeKeyPart(company || "")
        .replace(/\s+/g, "_")
        .slice(0, 40);
      return slug ? `previously_worked_${slug}` : "previously_worked";
    }
    // Voluntary self-ID — remember for autofill (Gender, Hispanic/Latino, …)
    if (/^gender$|gender identity|what is your gender|select.*gender/.test(text))
      return "eeo_gender";
    if (/hispanic|latino/.test(text)) return "eeo_hispanic_latino";
    if (/race|ethnicity|racial/.test(text)) return "eeo_race_ethnicity";
    if (/protected veteran|veteran status|^veteran$/.test(text))
      return "eeo_veteran";
    if (/disability|disabled/.test(text)) return "eeo_disability";
    if (/pronoun/.test(text)) return "eeo_pronoun";
    if (/sexual orientation/.test(text)) return "eeo_sexual_orientation";
    if (JN.isEeoLabel(label))
      return `eeo_${text.replace(/\s+/g, "_").slice(0, 80)}`;
    return `q_${text.replace(/\s+/g, "_").slice(0, 80)}`;
  };

  JN.indexAnswerMemory = function indexAnswerMemory(memory) {
    const index = Object.create(null);
    for (const item of memory || []) {
      if (!item?.key || !item.value) continue;
      index[item.key] = item;
    }
    return index;
  };

  JN.memoryValue = function memoryValue(profile, label, company) {
    const memory = profile?.answerMemory || [];
    if (!memory.length && !profile?.answerMemoryIndex) return "";
    const key = JN.answerMemoryKey(label, company);
    if (!key) return "";
    const index =
      profile.answerMemoryIndex ||
      JN.indexAnswerMemory(memory);
    if (index[key]?.value) return index[key].value;
    const text = JN.normalizeKeyPart(label);
    if (!text) return "";
    for (const item of Object.values(index)) {
      if (!item?.value) continue;
      if (item.key === key) return item.value;
      if (item.key.startsWith(key + "_") || key.startsWith(item.key + "_"))
        return item.value;
      const lab = JN.normalizeKeyPart(item.label || "");
      if (lab && (lab.includes(text) || text.includes(lab)) && lab.length > 8)
        return item.value;
    }
    return "";
  };

  JN.captureAnswers = function captureAnswers(company) {
    const now = new Date().toISOString();
    const answers = [];
    const seen = new Set();
    const nodes = [
      ...document.querySelectorAll("input, textarea, select, [role='combobox']"),
    ];
    for (const el of nodes) {
      if (
        el.type === "hidden" ||
        el.type === "file" ||
        el.type === "password" ||
        el.disabled ||
        String(el.id || "").startsWith("iti-") ||
        el.getAttribute("aria-hidden") === "true"
      ) {
        continue;
      }
      const label = JN.labelText(el);
      if (!label) continue;
      if (/first name|last name|email|phone|resume|cover letter|recaptcha/.test(label))
        continue;
      const key = JN.answerMemoryKey(label, company);
      if (!key || seen.has(key)) continue;
      let value = "";
      let kind = "text";
      if (JN.isCombobox(el) || el.tagName === "SELECT") {
        value = JN.comboboxDisplay(el) || el.value || "";
        kind = /^(yes|no)$/i.test(value.trim()) ? "yesno" : "select";
      } else {
        value = el.value || "";
      }
      value = String(value || "").trim();
      if (!value || /^select/i.test(value)) continue;
      seen.add(key);
      answers.push({
        key,
        label: label.slice(0, 200),
        value: value.slice(0, 2000),
        kind,
        updatedAt: now,
      });
    }
    return answers;
  };

  JN.fillFromMemory = async function fillFromMemory(payload) {
    const profile = { ...(payload.profile || {}) };
    const company = payload.job?.company || "";
    const memory = profile.answerMemory || [];
    if (!memory.length && !profile.answerMemoryIndex) return [];
    // Build once per fill pass for O(1) key hits.
    profile.answerMemoryIndex =
      profile.answerMemoryIndex || JN.indexAnswerMemory(memory);
    const filled = [];
    const nodes = [
      ...document.querySelectorAll("input, textarea, select, [role='combobox']"),
    ].filter(
      (el) =>
        el.type !== "hidden" &&
        el.type !== "file" &&
        !String(el.id || "").startsWith("iti-"),
    );
    for (const el of nodes) {
      const label = JN.labelText(el);
      if (!label) continue;
      const wanted = JN.memoryValue(profile, label, company);
      if (!wanted) continue;
      if (JN.isCombobox(el) || el.tagName === "SELECT") {
        if (await JN.fillCombobox(el, wanted))
          filled.push(label.slice(0, 48) || "memory");
        continue;
      }
      if (String(el.value || "").trim()) continue;
      JN.setNativeValue(el, wanted);
      filled.push(label.slice(0, 48) || "memory");
    }
    return filled;
  };

  JN.fillKnownComboboxes = async function fillKnownComboboxes(payload) {
    const profile = payload.profile || {};
    const company = payload.job?.company || "";
    const country = profile.country || profile.location || "";
    const filled = [];
    const nodes = [
      ...document.querySelectorAll("select, [role='combobox']"),
    ].filter((el) => !String(el.id || "").startsWith("iti-"));

    for (const el of nodes) {
      const label = JN.labelText(el);
      // EEO / voluntary self-ID is filled from answer memory, not profile heuristics.

      let wanted = JN.memoryValue(profile, label, company);
      if (!wanted) {
        if (
          country &&
          (/^country\b|phone country|country code/.test(label) ||
            /country of residence|current country|where do you (live|reside)/.test(
              label,
            ))
        ) {
          wanted = country;
        } else if (
          /located in the united kingdom|located in the uk|currently in the uk/.test(
            label,
          )
        ) {
          wanted = JN.yesNoFromCountry(profile, "united kingdom");
        } else if (
          /previously worked|worked at or consulted|former employee/.test(label)
        ) {
          if (profile.previouslyWorkedAtCompany === true) wanted = "Yes";
          if (profile.previouslyWorkedAtCompany === false) wanted = "No";
        } else if (/sponsor|visa/.test(label)) {
          if (profile.needsSponsorship === true) wanted = "Yes";
          if (profile.needsSponsorship === false) wanted = "No";
        }
      }
      if (!wanted) continue;
      if (await JN.fillCombobox(el, wanted)) filled.push(label.slice(0, 48) || "combobox");
    }
    return filled;
  };

  JN.remainingRequired = function remainingRequired() {
    const leftover = [];
    const nodes = document.querySelectorAll(
      "input, textarea, select, [role='combobox']",
    );
    for (const el of nodes) {
      if (
        el.type === "hidden" ||
        el.type === "file" ||
        el.disabled ||
        String(el.id || "").startsWith("iti-") ||
        el.getAttribute("aria-hidden") === "true"
      ) {
        continue;
      }
      const label = JN.labelText(el);
      const required =
        el.required ||
        el.getAttribute("aria-required") === "true" ||
        /\*/.test(label);
      if (!required) continue;
      const shown = JN.isCombobox(el) ? JN.comboboxDisplay(el) : el.value;
      if (String(shown || "").trim() && !/^select/i.test(String(shown).trim())) {
        continue;
      }
      const pretty = label.replace(/\s+/g, " ").trim();
      if (pretty && !leftover.includes(pretty)) leftover.push(pretty.slice(0, 90));
    }
    return leftover.slice(0, 8);
  };

  JN.hasBlockingCaptcha = function hasBlockingCaptcha() {
    return !!document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, [data-sitekey]',
    );
  };

  /** Click the primary ATS submit control. Used only in opt-in autonomous mode. */
  JN.attemptSubmit = function attemptSubmit() {
    if (JN.hasBlockingCaptcha()) {
      return { ok: false, reason: "captcha" };
    }
    const candidates = [
      ...document.querySelectorAll(
        'button, input[type="submit"], input[type="button"], a[role="button"], [role="button"]',
      ),
    ].filter((el) => JN.isVisible(el));
    const scored = candidates
      .map((el) => {
        const text = [
          el.innerText || "",
          el.value || "",
          el.getAttribute("aria-label") || "",
          el.getAttribute("name") || "",
          el.id || "",
        ]
          .join(" ")
          .toLowerCase()
          .replace(/\s+/g, " ");
        let score = 0;
        if (/\bsubmit application\b|\bsubmit my application\b/.test(text))
          score += 8;
        else if (/\bsubmit\b/.test(text)) score += 6;
        else if (/\bapply\b/.test(text) && !/\bapply with\b|\blinkedin\b/.test(text))
          score += 5;
        else if (/\bsend application\b|\bfinish\b|\bcomplete application\b/.test(text))
          score += 5;
        if (el.type === "submit") score += 2;
        if (/cancel|back|save draft|previous|next step|continue/.test(text))
          score -= 6;
        return { el, score, text };
      })
      .filter((row) => row.score >= 5)
      .sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best) return { ok: false, reason: "no_submit_button" };
    best.el.click();
    return { ok: true, label: (best.text || "submit").slice(0, 80) };
  };
})();
