import { appDeps } from '../../../../../server/container';
import { handleUnblock } from '../../../../../server/handlers/social';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ userId: string }> },
): Promise<Response> {
  const { userId } = await context.params;
  return handleUnblock(request, appDeps(), userId);
}
