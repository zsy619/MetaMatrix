package kbabc

import "encoding/json"

func jsonMarshalStd(v any) ([]byte, error) {
	return json.Marshal(v)
}
