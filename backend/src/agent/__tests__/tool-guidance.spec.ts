import { FRANKFURTER_SERVER_NAME } from '../../mcp/mcp.constants';
import { renderToolGuidance, withToolGuidance } from '../context/tool-guidance';
import {
  CONVERT_CURRENCY_TOOL_ID,
  GET_WEATHER_FORECAST_TOOL_ID,
} from '../tools';

/**
 * The generated tool section, and the honesty claim that travels with it.
 *
 * The regression these specs exist for is a prompt that describes capabilities
 * the agent does not have — which is not a cosmetic problem here, because the
 * agent is instructed to answer "what can you do?" from this list, so a stale
 * line is repeated verbatim to the user.
 */

const MAP_TOOLS = ['mapbox_search_and_geocode_tool', 'mapbox_directions_tool'];

describe('renderToolGuidance', () => {
  describe('without map tools', () => {
    const prompt = renderToolGuidance([]);

    it('still names both native tools', () => {
      expect(prompt).toContain(GET_WEATHER_FORECAST_TOOL_ID);
      expect(prompt).toContain(CONVERT_CURRENCY_TOOL_ID);
    });

    it('claims no map capability at all', () => {
      // Not "I cannot read maps" — nothing. A denial is an invitation to
      // discuss the missing feature (§4.5.35).
      expect(prompt).not.toMatch(/directions/i);
      expect(prompt).not.toMatch(/\bmap\b/i);
    });

    it('says weather and rates are the only live data', () => {
      expect(prompt).toContain(
        'Weather forecasts and exchange rates are the only live data you can see.',
      );
    });
  });

  describe('with map tools', () => {
    const prompt = renderToolGuidance(MAP_TOOLS);

    it('describes what the map tools do', () => {
      expect(prompt).toMatch(/directions/i);
      expect(prompt).toMatch(/travel times/i);
    });

    it('warns that map lookups are capped', () => {
      // The model has to be able to explain a refusal it will sometimes get.
      expect(prompt).toMatch(/limit/i);
    });

    it('includes map data in the live-data claim', () => {
      // The sentence that silently became false in phase 2's prompt the moment
      // a third live service appeared. Generated from the same set as the tool
      // paragraph, so the two cannot drift.
      expect(prompt).toContain(
        'Weather forecasts, exchange rates and map data are the only live data you can see.',
      );
      expect(prompt).not.toContain(
        'Weather forecasts and exchange rates are the only live data you can see.',
      );
    });

    it('does not enumerate which map tools survived', () => {
      // A partial outage must not produce a prompt listing the two tools that
      // happened to resolve.
      expect(prompt).not.toContain('mapbox_directions_tool');
    });
  });

  it('keeps both native tools in either state', () => {
    for (const ids of [[], MAP_TOOLS]) {
      const prompt = renderToolGuidance(ids);
      expect(prompt).toContain(GET_WEATHER_FORECAST_TOOL_ID);
      expect(prompt).toContain(CONVERT_CURRENCY_TOOL_ID);
    }
  });

  describe('with MCP tools from a server that is not Mapbox', () => {
    // The stage 4 state, and the ordinary state of the measurement harness:
    // the Frankfurter twin resolved, Mapbox did not. `hasMaps` used to be
    // `mcpToolIds.length > 0`, which was a safe reading of "any MCP tool means
    // Mapbox" only while Mapbox was the only server this client ever reached.
    const prompt = renderToolGuidance([`${FRANKFURTER_SERVER_NAME}_convert`]);

    it('claims no map capability', () => {
      // The prompt promises that everything claimed in it is true today, and
      // the agent answers capability questions *from this list* — so a wrong
      // sentence here is repeated verbatim to a user who asks what it can do.
      expect(prompt).not.toContain('map');
    });

    it('keeps the live-data sentence honest', () => {
      expect(prompt).toContain(
        'Weather forecasts and exchange rates are the only live data you can see.',
      );
    });

    it('still turns the map section on when Mapbox is among them', () => {
      const both = renderToolGuidance([
        ...MAP_TOOLS,
        `${FRANKFURTER_SERVER_NAME}_convert`,
      ]);

      expect(both).toContain(
        'Weather forecasts, exchange rates and map data are the only live data you can see.',
      );
    });
  });
});

describe('withToolGuidance', () => {
  it('appends the section to the base prompt, leaving it intact', () => {
    const base = 'You are Itinera.';

    expect(withToolGuidance(base, [])).toContain(base);
    expect(withToolGuidance(base, [])).toContain('## Tools');
    expect(withToolGuidance(base, [])).toContain('## Honesty');
  });
});
