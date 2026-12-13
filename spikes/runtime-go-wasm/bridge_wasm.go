package main

import (
	"encoding/json"
	"syscall/js"
)

func main() {
	current := session{}
	handle := js.FuncOf(func(this js.Value, args []js.Value) any {
		var command Command
		if err := json.Unmarshal([]byte(args[0].String()), &command); err != nil {
			return js.ValueOf(map[string]any{"failure": err.Error()})
		}
		result, err := current.dispatch(command)
		if err != nil {
			return js.ValueOf(map[string]any{"failure": err.Error()})
		}
		encoded, err := json.Marshal(result)
		if err != nil {
			return js.ValueOf(map[string]any{"failure": err.Error()})
		}
		return js.ValueOf(string(encoded))
	})
	js.Global().Set("cloudkumoDispatch", handle)
	select {}
}
