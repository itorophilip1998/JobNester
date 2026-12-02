"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "../ui/primitives";

export function MatchingSkills({
  selected,
  suggestions,
  disabled,
  onChange,
}: {
  selected: string[];
  suggestions: string[];
  disabled: boolean;
  onChange: (skills: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const selectedKeys = new Set(selected.map((skill) => skill.toLowerCase()));
  const choices = [
    ...new Map(
      suggestions.map((skill) => [skill.toLowerCase(), skill]),
    ).values(),
  ].filter(
    (skill) =>
      !selectedKeys.has(skill.toLowerCase()) &&
      skill.toLowerCase().includes(input.trim().toLowerCase()),
  );
  const atLimit = selected.length >= 50;

  function addSkills(text: string) {
    const additions = text
      .split(",")
      .map((skill) => skill.trim())
      .filter((skill) => skill && skill.length <= 200);
    const next = new Map<string, string>();
    for (const skill of [...selected, ...additions]) {
      const key = skill.toLowerCase();
      if (!next.has(key)) next.set(key, skill);
    }
    onChange([...next.values()].slice(0, 50));
    setInput("");
  }

  return (
    <fieldset className="matching-skills" disabled={disabled}>
      <legend>Matching skills</legend>
      {selected.length > 0 && (
        <div className="skill-pills">
          {selected.map((skill, index) => (
            <button
              key={`${skill}-${index}`}
              type="button"
              className="skill-pill selected"
              aria-label={`Remove ${skill}`}
              onClick={() => onChange(selected.filter((_, i) => i !== index))}
            >
              {skill} <X size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      <div className="matching-skills-input">
        <input
          aria-label="Add matching skills"
          placeholder="Search or enter a skill"
          maxLength={1000}
          value={input}
          disabled={atLimit}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (input.trim()) addSkills(input);
          }}
        />
        <Button
          small
          secondary
          disabled={atLimit || !input.trim()}
          onClick={() => addSkills(input)}
        >
          Add
        </Button>
      </div>
      {atLimit && <small className="fine-print">50 skills selected</small>}
      {!atLimit && choices.length > 0 && (
        <div className="skill-pills" role="group" aria-label="Suggested skills">
          {choices.slice(0, 8).map((skill) => (
            <button
              key={skill.toLowerCase()}
              type="button"
              className="skill-pill"
              aria-label={`Add ${skill}`}
              onClick={() => addSkills(skill)}
            >
              <Plus size={13} aria-hidden="true" /> {skill}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
