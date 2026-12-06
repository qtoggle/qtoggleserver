/** Replace `{"$ref": "#/pointer"}` objects with what they point to. Responses forwarded from slaves may have them. */
export function resolveJSONRefs<T>(root: T): T {
    function resolvePointer(pointer: string): unknown {
        let node: unknown = root
        for (const rawPart of pointer.split('/').slice(1)) {
            const part = rawPart.replace(/~1/g, '/').replace(/~0/g, '~')
            node = (node as Record<string, unknown> | undefined)?.[part]
        }

        return node
    }

    function resolve(node: unknown): unknown {
        if (Array.isArray(node)) {
            node.forEach((item, i) => {
                node[i] = resolve(item)
            })
        }
        else if (node && typeof node === 'object') {
            const obj = node as Record<string, unknown>
            const keys = Object.keys(obj)
            if (keys.length === 1 && keys[0] === '$ref' && typeof obj.$ref === 'string') {
                return resolvePointer(obj.$ref.substring(1))
            }

            for (const key of keys) {
                obj[key] = resolve(obj[key])
            }
        }

        return node
    }

    return resolve(root) as T
}
