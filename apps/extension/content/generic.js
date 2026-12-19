(() => {
  const JN = (window.__JOBNESTER_FILL = window.__JOBNESTER_FILL || {});

  const RULES = [
    {
      field: "email",
      min: 6,
      test: (t, el) =>
        el.type === "email" ||
        /e-?mail|emailaddress/i.test(t) ||
        el.autocomplete === "email",
    },
    {
      field: "phone",
      min: 5,
      test: (t, el) =>
        el.type === "tel" ||
        /phone|mobile|tel\b/i.test(t) ||
        el.autocomplete === "tel" ||
        el.autocomplete === "tel-national",
    },
    {
      field: "firstName",
      min: 5,
      test: (t, el) =>
        /first[\s_-]?name|given[\s_-]?name|fname/i.test(t) ||
        el.autocomplete === "given-name",
    },
    {
      field: "lastName",
      min: 5,
      test: (t, el) =>
        /last[\s_-]?name|family[\s_-]?name|surname|lname/i.test(t) ||
        el.autocomplete === "family-name",
    },
    {
      field: "fullName",
      min: 4,
      test: (t, el) =>
        (/^(name)$|full[\s_-]?name|your[\s_-]?name|applicant[\s_-]?name/i.test(
          t,
        ) ||
          el.autocomplete === "name") &&
        !/user|user.?name|company|first|last|file/i.test(t),
    },
    {
      field: "preferredName",
      min: 6,
      test: (t) => /prefer|preferred name|name you'd prefer/i.test(t),
    },
    {
      field: "linkedIn",
      min: 6,
      test: (t) => /linkedin/i.test(t),
    },
    {
      field: "portfolio",
      min: 5,
      test: (t, el) =>
        (/portfolio|personal.?site|website|homepage/i.test(t) ||
          el.type === "url" ||
          el.autocomplete === "url") &&
        !/github/i.test(t),
    },
    {
      field: "github",
      min: 5,
      test: (t) => /github/i.test(t),
    },
    {
      field: "location",
      min: 5,
      test: (t, el) =>
        (/\bcity\b|\blocation\b|where.?do.?you.?live|address.?city/i.test(t) &&
          !/ethnicity|race/i.test(t)) ||
        el.autocomplete === "address-level2",
    },
    {
      field: "coverLetter",
      min: 5,
      test: (t, el) =>
        el.tagName === "TEXTAREA" &&
        /cover|additional.?info|message|comment|why.?do.?you|motivation/i.test(
          t,
        ),
    },
  ];

  JN.genericFill = async function genericFill(payload, options = {}) {
    const p = payload.profile || {};
    const names = JN.splitName(p);
    const values = {
      firstName: names.first,
      lastName: names.last,
      fullName: names.full,
      email: payload.overrides?.contactEmail || p.contactEmail || "",
      phone: payload.overrides?.phone || p.phone || "",
      location: p.location || p.country || "",
      linkedIn: p.linkedInUrl || "",
      portfolio: p.portfolioUrl || "",
      github: p.githubUrl || "",
      coverLetter:
        payload.overrides?.coverLetter ||
        payload.coverLetter ||
        payload.application?.coverLetter ||
        "",
      preferredName: p.preferredName || names.first || names.full,
    };

    const candidates = [
      ...document.querySelectorAll("input, textarea"),
    ].filter((el) => {
      if (!JN.isVisible(el)) return false;
      if (el.type === "file" || el.type === "hidden" || el.type === "submit")
        return false;
      if (el.type === "checkbox" || el.type === "radio" || el.type === "button")
        return false;
      if (JN.isCombobox(el) || String(el.id || "").startsWith("iti-")) return false;
      return true;
    });

    const filled = [];
    const skipped = [];
    const used = new Set();

    for (const rule of RULES) {
      const value = values[rule.field];
      if (!value) {
        skipped.push({ field: rule.field, reason: "no value" });
        continue;
      }
      let best = null;
      let bestScore = 0;
      for (const el of candidates) {
        if (used.has(el)) continue;
        const t = JN.labelText(el);
        if (!rule.test(t, el)) continue;
        let score = rule.min;
        if (el.autocomplete && rule.test(t, el)) score += 2;
        if (el.required) score += 1;
        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }
      if (!best || bestScore < rule.min) {
        skipped.push({ field: rule.field, reason: "low confidence / not found" });
        continue;
      }
      if (!String(best.value || "").trim()) JN.setNativeValue(best, value);
      used.add(best);
      filled.push(rule.field);
    }

    const combos = await JN.fillKnownComboboxes(payload);
    filled.push(...combos);
    filled.push(...(await JN.fillKnownTextFields(payload)));
    const remembered = await JN.fillFromMemory(payload);
    filled.push(...remembered);
    await JN.wait(320);
    filled.push(...(await JN.fillKnownComboboxes(payload)));
    filled.push(...(await JN.fillKnownTextFields(payload)));
    filled.push(...(await JN.fillFromMemory(payload)));

    const upload = options.skipUpload
      ? options.upload || { uploaded: false, reason: "handled" }
      : JN.uploadResume(payload.pdfBase64, payload.fileName);
    if (!upload.uploaded && !options.skipUpload)
      skipped.push({ field: "resume", reason: upload.reason || "not uploaded" });

    // Report remaining unlabeled visible fields as skipped for popup visibility.
    const leftover = candidates.filter((el) => !used.has(el)).slice(0, 12);
    for (const el of leftover) {
      const label = JN.labelText(el).slice(0, 80) || el.name || el.id || el.type;
      skipped.push({ field: label || "unknown", reason: "unmatched" });
    }

    return { adapter: "generic", filled, skipped, upload };
  };
})();
