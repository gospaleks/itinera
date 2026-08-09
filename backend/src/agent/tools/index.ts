import {
  CONVERT_CURRENCY_TOOL_ID,
  createConvertCurrencyTool,
} from './convert-currency.tool';
import {
  GET_WEATHER_FORECAST_TOOL_ID,
  createWeatherForecastTool,
} from './get-weather-forecast.tool';
import type { ToolHttpDeps } from './http';

export {
  CONVERT_CURRENCY_TOOL_ID,
  createConvertCurrencyTool,
  type ConvertCurrencyOutput,
} from './convert-currency.tool';
export {
  GET_WEATHER_FORECAST_TOOL_ID,
  createWeatherForecastTool,
  type WeatherForecastOutput,
} from './get-weather-forecast.tool';
export {
  TOOL_HTTP_TIMEOUT_MS,
  UpstreamError,
  describeUpstreamFailure,
  requestJson,
  type ToolFetch,
  type ToolHttpDeps,
  type UpstreamFailureKind,
} from './http';
export { FORECAST_HORIZON_DAYS, describeWeatherCode } from './open-meteo';
export {
  emitProgress,
  type ToolProgress,
  type ToolProgressStatus,
} from './progress';

/**
 * Every native tool the travel agent is given.
 *
 * **Keyed by tool id, and that is load-bearing.** Mastra derives the `toolName`
 * that appears in the stream and in the transcript from the *record key*, not
 * from the tool's `id` — so registering these as `{ weatherTool }` would put
 * `weatherTool` on the wire while the id said `get_weather_forecast`, and every
 * client and trace would have to know both names. The agent record in
 * `mastra.provider.ts` is keyed the same way for the same reason.
 *
 * `deps` is empty in production: the defaults *are* the production
 * configuration. It exists so a spec can inject a `fetch` and a fixed clock.
 */
export function createTravelTools(deps: ToolHttpDeps = {}) {
  return {
    [GET_WEATHER_FORECAST_TOOL_ID]: createWeatherForecastTool(deps),
    [CONVERT_CURRENCY_TOOL_ID]: createConvertCurrencyTool(deps),
  };
}
