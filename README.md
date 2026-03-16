# Unsub - Gmail Unsubscribe Chrome Extension

**Status:** 🚧 In Development (v0.1.24)

A Chrome extension that helps Gmail users batch-unsubscribe from promotional clutter without granting third-party app access.

## Features

- **Zero OAuth (Target)**: Operates entirely in your browser session
- **Standards-First**: Uses RFC 8058 and RFC 2369 List-Unsubscribe headers
- **Batch Processing**: Unsubscribe from multiple senders at once
- **Transparent**: Full audit trail with DOM snapshots

## Current Status

**⚠️ Development Blocked**
- Gmail DOM message ID extraction failing in empty/conversation view inboxes
- Successfully detects senders with List-Unsubscribe headers (28% coverage in tests)
- See [LESSONS_LEARNED.md](LESSONS_LEARNED.md) for detailed analysis

## Tech Stack

- **Framework**: WXT 0.20.19 (Chrome Extension MV3)
- **Build**: Vite 8.0.0 with Rolldown
- **Testing**: Vitest 4.1.0
- **Language**: TypeScript (strict mode)

## Project Structure

```
unsub/                              # Chrome extension source
├── entrypoints/
│   ├── background.ts              # Service worker
│   ├── gmail-parser.content.ts    # Gmail DOM parser
│   └── popup/                     # Extension UI
├── src/
│   ├── agent/                     # Unsubscribe execution logic
│   ├── storage/                   # Encrypted local storage
│   ├── types/                     # TypeScript definitions
│   └── utils/                     # Detection & domain matching
└── tests/                         # Unit & integration tests

LESSONS_LEARNED.md                 # 8-hour debug session documentation
CLAUDE.md                          # Product requirements & architecture
```

## Installation (Development)

```bash
cd unsub
npm install
npm run build

# Load extension in Chrome:
# 1. Open chrome://extensions
# 2. Enable "Developer mode"
# 3. Click "Load unpacked"
# 4. Select the unsub/.output/chrome-mv3 directory
```

## Testing

```bash
npm test              # Run unit tests
npm run test:watch    # Watch mode
npm run lint          # ESLint
npm run typecheck     # TypeScript validation
```

## Documentation

- **[LESSONS_LEARNED.md](LESSONS_LEARNED.md)**: Technical deep dive into 9 debugging issues
- **[CLAUDE.md](CLAUDE.md)**: Complete product requirements and architecture
- **[TODO.md](unsub/TODO.md)**: Development roadmap

## Strategic Decisions

### Why Gmail DOM Parsing is Hard

Gmail's DOM structure:
- Varies by view (standard/conversation/compact)
- Uses obfuscated class names (`.acZ`, `.yO`)
- Changes frequently with A/B tests
- Has no standardized attributes for message IDs

**Current blocker**: Empty/sparse inboxes have different DOM than promotional-heavy inboxes.

### Path Forward (Options)

1. **Test with Promotions Tab**: May work with promotional email DOM structure
2. **Pivot to Gmail API**: Use `gmail.metadata` scope (reliable, requires OAuth)
3. **Ship List-Unsubscribe Only**: Works today, covers 50-70% of bulk senders
4. **Deep DOM Inspection**: 2-3+ more iterations, ongoing maintenance burden

**Recommendation**: Option 3 - Ship working MVP, iterate based on user feedback.

## What Works Today (v0.1.22)

✅ **Detection**:
- List-Unsubscribe header extraction (RFC 2369)
- RFC 8058 one-click support detection
- Known newsletter domain matching (~50 platforms)
- Sender frequency analysis
- Detection threshold scoring (30 points minimum)

✅ **Core Logic**:
- State machine for batch processing
- Path A (RFC 8058) / Path B (browser nav) / Path C (manual) routing
- Safety controls (blocklist, pause triggers)
- Encrypted audit trail storage

❌ **Blocked**:
- Gmail DOM message ID extraction
- Body link extraction from MIME-encoded HTML
- End-to-end unsubscribe execution

## Test Results

```
✓ 28 passing tests
  - Controller state machine (6 tests)
  - Detection engine (8 tests)
  - Domain matching (4 tests)
  - Unsubscribe extractor (10 tests)
```

## Known Issues

1. **Message ID Extraction Fails** (v0.1.24)
   - Symptom: `Row stats: 0/2 have message IDs`
   - Cause: Gmail rows have no `data-*` attributes in current inbox state
   - Impact: Cannot fetch email headers → entire pipeline blocked

2. **MIME Encoding Fixed But Untested** (v0.1.23)
   - Fixed: Content-Transfer-Encoding extraction from HTML part's own headers
   - Status: Can't test until Issue #1 resolved

See [LESSONS_LEARNED.md](LESSONS_LEARNED.md) for complete analysis of all 9 issues encountered.

## Contributing

This project is in early development. Contributions welcome once MVP is unblocked.

## License

[To be determined]

## Contact

[Your contact information]

---

**Last Updated**: March 16, 2026
**Version**: 0.1.24 (diagnostic build)
**Status**: Awaiting strategic decision on path forward
