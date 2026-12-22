import { appDeps } from '../../../../../server/container';
import { handleListLanguages } from '../../../../../server/handlers/travel';

export function GET(request: Request): Promise<Response> {
  return handleListLanguages(request, appDeps());
}
