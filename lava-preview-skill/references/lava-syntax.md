# Writing Lava for Rock RMS

Lava is Rock's templating language, built on Liquid (DotLiquid) with Rock-specific
filters, tags, and commands. This is the knowledge the agent uses to *author*
templates. Keep test templates **read-only** unless the user explicitly asks for
(and approves) a command — see `dangerous-commands.md`.

Reference: https://community.rockrms.com/lava

## The two syntaxes

- **Output** — `{{ ... }}` prints a value.
  ```liquid
  Hello, {{ CurrentPerson.NickName }}!
  ```
- **Tags** — `{% ... %}` are logic/structure and print nothing themselves.
  ```liquid
  {% if CurrentPerson %}Welcome back{% else %}Please log in{% endif %}
  ```

## Variables & assignment

```liquid
{% assign name = 'World' %}
{% assign count = 3 %}
{{ name }} x{{ count }}
```

`{% capture %}` stores rendered output in a variable:
```liquid
{% capture greeting %}Hi {{ name }}{% endcapture %}
{{ greeting }}
```

## Control flow

```liquid
{% if person.Age >= 18 %}Adult{% elseif person.Age >= 13 %}Teen{% else %}Child{% endif %}

{% case status %}
  {% when 'A' %}Active
  {% when 'I' %}Inactive
  {% else %}Unknown
{% endcase %}

{% for group in CurrentPerson.Groups %}
  {{ forloop.index }}. {{ group.Name }}
{% endfor %}
```

## Filters

Filters transform output with a pipe `|`. Rock adds many on top of Liquid's.

```liquid
{{ 'Now' | Date:'dddd, MMMM d, yyyy' }}
{{ person.Email | Default:'(no email)' }}
{{ 'hello world' | Capitalize }}
{{ 1234.5 | FormatAsCurrency }}
{{ myList | OrderBy:'LastName' | Select:'FullName' | Join:', ' }}
```

Common Rock filters: `Date`, `DateAdd`, `Default`, `FormatAsCurrency`, `Number`,
`Pluralize`, `PersonById`, `GroupById`, `Attribute`, `Property`, `Where`,
`Select`, `OrderBy`, `First`, `Last`, `Size`, `ToJSON`, `FromJSON`.

## The Entity command (read pattern)

The Entity command queries Rock data with a consistent pattern. This is the
**read-only** workhorse for test templates. The command name is the lowercased
entity (e.g. `person`, `group`, `groupmember`).

```liquid
{% person where:'LastName == "Decker" && NickName == "Ted"' %}
  {% for person in personItems %}
    {{ person.FullName }} — {{ person.Email }}
  {% endfor %}
{% endperson %}
```

Notes:
- Results land in a collection named `<entity>Items` (e.g. `personItems`).
- Supports `where:`, `limit:`, `sort:`, `expression:`, `securityenabled:`,
  `iterator:` parameters.
- The Entity command must be enabled server-side (see `rock-api.md`,
  EnabledLavaCommands). It is read-oriented; flag any block that looks like it
  mutates data (see guardrails).

Reference: https://community.rockrms.com/rocku/lava/entity-commands

## Shortcodes

Shortcodes are reusable Lava components invoked like tags, e.g. `{[ panel ]}` …
`{[ endpanel ]}`, `{[ chart ]}`, `{[ accordion ]}`. They render Bootstrap markup,
which is why the preview wrapper loads Rock's bootstrap/theme CSS.

```liquid
{[ panel title:'Summary' icon:'fa fa-info' ]}
  Panel body content here.
{[ endpanel ]}
```

## Whitespace control

Use `{%-` / `-%}` and `{{-` / `-}}` to trim surrounding whitespace — helpful for
clean HTML output and avoiding stray blank lines.

## Comments

```liquid
{% comment %}This will not render.{% endcomment %}
```

## Patterns for safe test templates

When building a template just to exercise/preview output:

- Prefer literals and the read-only Entity command over commands that touch
  external systems.
- Seed context with prepend Lava (config `request.lavaToPrepend`), e.g.
  `{% assign CurrentPerson = 1234 | PersonById %}`.
- Add a tiny visible "sentinel" near the top so a blank screenshot is obviously
  wrong, e.g. `<p>render ok {{ 'Now' | Date:'HH:mm:ss' }}</p>`.
- After rendering, check the output for `Lava Error` / `Liquid error` strings —
  `run-lava.mjs` reports these in its JSON `errors` array.
