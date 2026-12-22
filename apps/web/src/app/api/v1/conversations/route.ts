import { appDeps } from '../../../../server/container';
import { handleListConversations } from '../../../../server/handlers/social';

export function GET(request: Request): Promise<Response> {
  return handleListConversations(request, appDeps());
}
