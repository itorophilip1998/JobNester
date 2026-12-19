(() => {
  const JN = (window.__JOBNESTER_FILL = window.__JOBNESTER_FILL || {});

  function valuesFromPayload(payload) {
    const p = payload.profile || {};
    const names = JN.splitName(p);
    const cover =
      payload.overrides?.coverLetter ||
      payload.coverLetter ||
      payload.application?.coverLetter ||
      "";
    return {
      firstName: names.first,
      lastName: names.last,
      fullName: names.full,
      email: payload.overrides?.contactEmail || p.contactEmail || "",
      phone: payload.overrides?.phone || p.phone || "",
      location: p.location || p.country || "",
      linkedIn: p.linkedInUrl || "",
      portfolio: p.portfolioUrl || "",
      github: p.githubUrl || "",
      website: p.portfolioUrl || p.githubUrl || "",
      headline: p.headline || "",
      preferredName: p.preferredName || names.first || names.full,
      country: p.country || p.location || "",
      coverLetter: cover,
      company: payload.job?.company || "",
    };
  }

  function fillIfEmpty(selectors, value) {
    if (!value) return false;
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el || !JN.isVisible(el) || JN.isCombobox(el)) continue;
        if (String(el.value || "").trim()) return true;
        JN.setNativeValue(el, value);
        return true;
      } catch {
        /* bad selector */
      }
    }
    return false;
  }

  async function fillCoverLetter(text) {
    if (!text) return false;
    let area = document.querySelector(
      "#cover_letter_text, textarea[id*='cover' i], textarea[name*='cover' i]",
    );
    if (!area) {
      await JN.clickCoverLetterManual();
      area = document.querySelector(
        "#cover_letter_text, textarea[id*='cover' i], textarea[name*='cover' i]",
      );
    }
    if (!area) return false;
    JN.setNativeValue(area, text);
    return true;
  }

  JN.adapters = {
    async greenhouse(payload) {
      const v = valuesFromPayload(payload);
      const map = {
        firstName: [
          'input[name="job_application[first_name]"]',
          'input[autocomplete="given-name"]',
          "#first_name",
          'input[name="first_name"]',
        ],
        lastName: [
          'input[name="job_application[last_name]"]',
          'input[autocomplete="family-name"]',
          "#last_name",
          'input[name="last_name"]',
        ],
        email: [
          'input[name="job_application[email]"]',
          'input[type="email"]',
          'input[autocomplete="email"]',
          "#email",
        ],
        phone: [
          'input[name="job_application[phone]"]',
          'input[type="tel"]',
          'input[autocomplete="tel"]',
          "#phone",
        ],
        location: [
          "#candidate-location",
          'input[name="job_application[location]"]',
          'input[autocomplete="address-level2"]',
          'input[name*="location" i]',
        ],
        linkedIn: [
          'input[autocomplete="linkedin"]',
          'input[name*="linkedin" i]',
          'input[id*="linkedin" i]',
          'input[aria-label*="LinkedIn" i]',
        ],
        portfolio: [
          'input[name*="website" i]',
          'input[name*="portfolio" i]',
          'input[id*="website" i]',
          'input[id*="portfolio" i]',
        ],
        coverLetter: [
          'textarea[name="job_application[cover_letter_text]"]',
          'textarea[id*="cover" i]',
          'textarea[name*="cover" i]',
          "#cover_letter_text",
        ],
      };
      const result = JN.fillBySelectors(map, v);
      // Greenhouse often uses a full name field on newer boards.
      if (!result.filled.includes("firstName") && v.fullName) {
        const full = document.querySelector(
          'input[name*="full_name" i], input[autocomplete="name"], input[name="name"]',
        );
        if (full && JN.isVisible(full)) {
          JN.setNativeValue(full, v.fullName);
          result.filled.push("fullName");
        }
      }
      if (
        fillIfEmpty(
          [
            'input[aria-label*="LinkedIn" i]',
            'input[id*="linkedin" i]',
            'input[name*="linkedin" i]',
          ],
          v.linkedIn,
        )
      ) {
        if (!result.filled.includes("linkedIn")) result.filled.push("linkedIn");
      }
      if (
        fillIfEmpty(
          [
            'input[aria-label*="prefer" i]',
            'input[aria-label*="preferred" i]',
          ],
          v.preferredName,
        )
      ) {
        result.filled.push("preferredName");
      }
      const combos = await JN.fillKnownComboboxes(payload);
      result.filled.push(...combos);
      result.filled.push(...(await JN.fillKnownTextFields(payload)));
      const remembered = await JN.fillFromMemory(payload);
      result.filled.push(...remembered);
      await JN.wait(320);
      result.filled.push(...(await JN.fillKnownComboboxes(payload)));
      result.filled.push(...(await JN.fillKnownTextFields(payload)));
      result.filled.push(...(await JN.fillFromMemory(payload)));
      if (await fillCoverLetter(v.coverLetter)) {
        if (!result.filled.includes("coverLetter")) result.filled.push("coverLetter");
      }
      const upload = JN.uploadResume(payload.pdfBase64, payload.fileName);
      return { adapter: "greenhouse", ...result, upload };
    },

    async lever(payload) {
      const v = valuesFromPayload(payload);
      const map = {
        fullName: [
          'input[name="name"]',
          'input[data-qa="name-input"]',
          'input[autocomplete="name"]',
        ],
        email: [
          'input[name="email"]',
          'input[type="email"]',
          'input[data-qa="email-input"]',
        ],
        phone: [
          'input[name="phone"]',
          'input[type="tel"]',
          'input[data-qa="phone-input"]',
        ],
        location: [
          'input[name="location"]',
          'input[data-qa="location-input"]',
          'input[autocomplete="address-level2"]',
        ],
        linkedIn: [
          'input[name="urls[LinkedIn]"]',
          'input[name*="linkedin" i]',
          'input[placeholder*="LinkedIn" i]',
        ],
        portfolio: [
          'input[name="urls[Portfolio]"]',
          'input[name="urls[Other]"]',
          'input[name*="portfolio" i]',
          'input[name*="website" i]',
        ],
        github: [
          'input[name="urls[GitHub]"]',
          'input[name*="github" i]',
        ],
        coverLetter: [
          'textarea[name="comments"]',
          'textarea[name*="cover" i]',
          'textarea[data-qa="cover-letter"]',
          "textarea#additional-information",
        ],
      };
      const result = JN.fillBySelectors(map, v);
      if (
        !result.filled.includes("fullName") &&
        (v.firstName || v.lastName)
      ) {
        const first = document.querySelector(
          'input[name="firstName"], input[autocomplete="given-name"]',
        );
        const last = document.querySelector(
          'input[name="lastName"], input[autocomplete="family-name"]',
        );
        if (first && JN.isVisible(first) && v.firstName) {
          JN.setNativeValue(first, v.firstName);
          result.filled.push("firstName");
        }
        if (last && JN.isVisible(last) && v.lastName) {
          JN.setNativeValue(last, v.lastName);
          result.filled.push("lastName");
        }
      }
      const combos = await JN.fillKnownComboboxes(payload);
      result.filled.push(...combos);
      result.filled.push(...(await JN.fillKnownTextFields(payload)));
      const remembered = await JN.fillFromMemory(payload);
      result.filled.push(...remembered);
      await JN.wait(320);
      result.filled.push(...(await JN.fillKnownComboboxes(payload)));
      result.filled.push(...(await JN.fillKnownTextFields(payload)));
      result.filled.push(...(await JN.fillFromMemory(payload)));
      const upload = JN.uploadResume(payload.pdfBase64, payload.fileName);
      return { adapter: "lever", ...result, upload };
    },

    async ashby(payload) {
      const v = valuesFromPayload(payload);
      const map = {
        firstName: [
          'input[name="firstName"]',
          'input[autocomplete="given-name"]',
          'input[aria-label*="First" i]',
        ],
        lastName: [
          'input[name="lastName"]',
          'input[autocomplete="family-name"]',
          'input[aria-label*="Last" i]',
        ],
        fullName: [
          'input[name="_systemfield_name"]',
          'input[autocomplete="name"]',
          'input[aria-label*="Full name" i]',
          'input[aria-label="Name"]',
        ],
        email: [
          'input[name="_systemfield_email"]',
          'input[type="email"]',
          'input[autocomplete="email"]',
          'input[aria-label*="Email" i]',
        ],
        phone: [
          'input[type="tel"]',
          'input[autocomplete="tel"]',
          'input[aria-label*="Phone" i]',
        ],
        location: [
          'input[aria-label*="Location" i]',
          'input[name*="location" i]',
          'input[autocomplete="address-level2"]',
        ],
        linkedIn: [
          'input[aria-label*="LinkedIn" i]',
          'input[name*="linkedin" i]',
        ],
        portfolio: [
          'input[aria-label*="Website" i]',
          'input[aria-label*="Portfolio" i]',
          'input[name*="website" i]',
          'input[name*="portfolio" i]',
        ],
        coverLetter: [
          'textarea[aria-label*="Cover" i]',
          'textarea[name*="cover" i]',
          'textarea[aria-label*="Additional" i]',
        ],
      };
      // Prefer first/last when both available; else full name on Ashby's single name field.
      const prefer = { ...map };
      if (v.firstName && v.lastName) {
        delete prefer.fullName;
      } else {
        delete prefer.firstName;
        delete prefer.lastName;
      }
      const result = JN.fillBySelectors(prefer, v);
      if (!result.filled.includes("coverLetter") && v.coverLetter) {
        const areas = [...document.querySelectorAll("textarea")].filter(JN.isVisible);
        const best = areas
          .map((el) => {
            const t = JN.labelText(el);
            let score = 0;
            if (/cover|additional|message|comment/i.test(t)) score += 4;
            if (/resume|summary/i.test(t)) score += 1;
            return { el, score };
          })
          .sort((a, b) => b.score - a.score)[0];
        if (best && best.score >= 4) {
          JN.setNativeValue(best.el, v.coverLetter);
          result.filled.push("coverLetter");
          result.skipped = result.skipped.filter((s) => s.field !== "coverLetter");
        }
      }
      const combos = await JN.fillKnownComboboxes(payload);
      result.filled.push(...combos);
      result.filled.push(...(await JN.fillKnownTextFields(payload)));
      const remembered = await JN.fillFromMemory(payload);
      result.filled.push(...remembered);
      await JN.wait(320);
      result.filled.push(...(await JN.fillKnownComboboxes(payload)));
      result.filled.push(...(await JN.fillKnownTextFields(payload)));
      result.filled.push(...(await JN.fillFromMemory(payload)));
      const upload = JN.uploadResume(payload.pdfBase64, payload.fileName);
      return { adapter: "ashby", ...result, upload };
    },
  };

  JN.detectAdapter = function detectAdapter(href = location.href) {
    try {
      const host = new URL(href).hostname;
      if (
        host === "boards.greenhouse.io" ||
        host === "job-boards.greenhouse.io" ||
        host.endsWith(".greenhouse.io")
      )
        return "greenhouse";
      if (host === "jobs.lever.co" || host.endsWith(".lever.co")) return "lever";
      if (host === "jobs.ashbyhq.com" || host.endsWith(".ashbyhq.com"))
        return "ashby";
    } catch {
      /* ignore */
    }
    return "generic";
  };
})();
